/*
 * [y] hybris Platform
 *
 * Copyright (c) 2026 SAP SE or an SAP affiliate company. All rights reserved.
 *
 * This software is the confidential and proprietary information of SAP
 * ("Confidential Information"). You shall not disclose such Confidential
 * Information and shall use it only in accordance with the terms of the
 * license agreement you entered into with SAP.
 */
import {
  Component,
  Input,
  OnDestroy,
  OnInit,
  ChangeDetectorRef,
  ViewEncapsulation,
  CUSTOM_ELEMENTS_SCHEMA,
  inject,
} from '@angular/core';
import { Subscription, combineLatest } from 'rxjs';
import { AccessService, EasyInstallerService, ExtensionProcessService, ListState, PageAddress, PageAddressService, PageName, RepositoryService, RunningEventsService } from '../../services';
import { ExtensionStoreService } from '../../stores';
import { clearMessages, getCSRFHeaders, getContextPath, getErrorMessage, handleApiError, notifyError, notifyResponse, notifySuccess, createLogger } from '../../utils';
import { Extension, Repository, InstallerResponse, RunningEvent } from '../../models';
import { RepositoryComponent } from '../repository/repository.component';
import { EasyInstallWizardComponent } from '../easy-install-wizard/easy-install-wizard.component';
import { EasyEventDetailsComponent } from '../easy-event-details/easy-event-details.component';
import { ExtensionQuestionDialogComponent } from '../extension-question-dialog/extension-question-dialog.component';
import { RunningEventsComponent } from '../running-events/running-events.component';
import { MessagesComponent } from '../messages/messages.component';
import { TimePipe, TranslatePipe, TranslationService } from '../../i18n';
import { ExtensionPageComponent } from '../extension-page/extension-page.component';
import { ExtensionsComponent } from '../extensions/extensions.component';

/** So that the message stays short */
const MAX_NAMES = 5;

@Component({
  selector: 'app-repositories',
  standalone: true,
  imports: [TimePipe, ExtensionPageComponent, ExtensionsComponent, MessagesComponent, ExtensionQuestionDialogComponent, RepositoryComponent, EasyInstallWizardComponent, EasyEventDetailsComponent, TranslatePipe, RunningEventsComponent],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  encapsulation: ViewEncapsulation.None,
  templateUrl: './repositories.component.html',
})
export class RepositoriesComponent implements OnInit, OnDestroy {
  @Input() page: PageName = 'repositories';

  repoList: Repository[] = [];
  readonly noState: ListState = { search: '', filter: '', sort: '' };
  /** The name of the extension or repository in the address that this shop does not have */
  missing = '';
  state: PageAddress = inject(PageAddressService).current;
  events: RunningEvent[] = [];
  extensions: Extension[] = [];
  busyRepositories: ReadonlySet<string> = new Set();
  /** The number of the repository that is being fetched, while all are checked for updates */
  checking = 0;
  busy = false;
  loading = true;
  /** Why the repositories could not be read the last time */
  loadError = '';
  loadedAt: Date | null = null;

  private readonly repositoryService = inject(RepositoryService);
  private readonly easyInstallerService = inject(EasyInstallerService);
  private readonly extensionStore = inject(ExtensionStoreService);
  private readonly access = inject(AccessService);
  private readonly translation = inject(TranslationService);
  protected readonly address = inject(PageAddressService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly consoleTitle = document.title.split('|')[0].trim();
  private readonly running = inject(RunningEventsService);
  private readonly process = inject(ExtensionProcessService);
  private readonly subscriptions = new Subscription();
  private readonly logger = createLogger('Repositories');

  ngOnInit(): void {
    this.subscriptions.add(combineLatest([this.address.state$, this.extensionStore.extensions$]).subscribe(([state, extensions]) => {
      this.state = state;
      this.extensions = extensions;
      this.followAddress();
      this.cdr.markForCheck();
    }));
    this.subscriptions.add(this.running.events$.subscribe((events) => {
      this.events = events;
      this.busyRepositories = new Set(events.filter(({ startup }) => !startup).map(({ repository }) => repository));
      this.cdr.markForCheck();
    }));
    this.subscriptions.add(this.running.changed$.subscribe(() => this.getRepositories()));
    this.running.start();
    this.getRepositories();
  }

  ngOnDestroy(): void {
    this.running.stop();
    this.subscriptions.unsubscribe();
  }

  /** The repository of the address, or the first one */
  get openRepository(): string {
    const code = this.state.repository || this.state.extension?.repository;
    return (this.repoList.find((repo) => repo.code === code) ?? this.repoList[0])?.code ?? '';
  }

  /** The page of the repositories shows its actions for all extensions in the tab */
  get shownEvents(): RunningEvent[] {
    if (this.page === 'extensions') return this.events;
    const processed = new Set(this.repoList.filter(({ runningEventId }) => runningEventId).map(({ code }) => code));
    return this.events.filter(({ repository }) => !processed.has(repository));
  }

  get unreadable(): Repository[] {
    return this.repoList.filter((repo) => repo.unreadable);
  }

  openTab(event: Event): void {
    const index = (event as CustomEvent).detail?.tabIndex;
    const repo = this.repoList[index];
    if (!repo || repo.code === this.openRepository) return;
    this.address.change({ repository: repo.code, search: '', filter: '', extension: null });
    // The tabs select themselves. Without this, "back" before the next frame would look like no change and leave this tab open
    this.cdr.detectChanges();
  }

  /** Names what the address shows in the title, and finds out if the shop has it */
  private followAddress(): void {
    const { repository, extension } = this.state;
    const found = extension && this.extensionStore.extensions.find(({ id, repoCode }) => id === extension.id && repoCode === extension.repository);
    this.missing = '';
    if (this.repoList.length) {
      if (repository && !this.repoList.some(({ code }) => code === repository)) this.missing = repository;
      if (extension && !found && !this.unreadable.some(({ code }) => code === extension.repository)) this.missing = extension.id;
    }
    document.title = [found?.name, this.translation.translate(`page.${this.page}`), this.consoleTitle].filter(Boolean).join(' – ');
  }

  async getRepositories(): Promise<void> {
    this.logger.debug('Retrieving all configured repositories...');
    this.loading = true;
    this.cdr.detectChanges();
    try {
      this.repoList = await this.repositoryService.getRepositories(getContextPath(), getCSRFHeaders());
      this.access.readOnly = this.repoList.some((repo) => repo.readOnly);
      this.syncExtensionsFromRepositories();
      this.followAddress();
      this.loadedAt = new Date();
      this.loadError = '';
      this.logger.debug('Retrieved configured repositories.', this.repoList);
    } catch (error: any) {
      this.logger.error('Failed to retrieve repositories', error);
      this.loadError = getErrorMessage(error, 'Failed to retrieve repositories');
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  private syncExtensionsFromRepositories(): void {
    for (const repo of this.repoList) {
      this.extensionStore.setExtensions(repo.extensions ?? [], repo.code);
    }
  }

  /** Fetches all repositories one after the other, and says what is new */
  async checkForUpdates(): Promise<void> {
    if (this.checking) return;
    const before = new Map(this.extensionStore.extensions.map((extension) => [`${extension.repoCode}/${extension.id}`, extension]));
    const problems: string[] = [];
    for (const repo of this.repoList) {
      this.checking++;
      this.cdr.detectChanges();
      const problem = await this.fetchRepository(repo);
      if (problem) problems.push(problem);
    }
    await this.getRepositories();
    this.running.askAgain();
    this.checking = 0;
    const now = this.extensionStore.extensions.map((extension) => ({ extension, old: before.get(`${extension.repoCode}/${extension.id}`) }));
    const added = now.filter(({ old }) => !old).map(({ extension }) => extension.name);
    const updates = now.filter(({ extension, old }) => old && extension.updateAvailable && (!old.updateAvailable || old.version?.available !== extension.version?.available))
      .map(({ extension }) => extension.name);
    const t = (key: string, names: string[]) => this.translation.translate(key, { names: names.slice(0, MAX_NAMES).join(', ') + (names.length > MAX_NAMES ? ' …' : '') });
    const news = [...(updates.length ? [t('check.updates', updates)] : []), ...(added.length ? [t('check.added', added)] : [])];
    clearMessages('check:news');
    clearMessages('check:problems');
    if (news.length || problems.length < this.repoList.length) notifySuccess(news.join(' ') || this.translation.translate('check.nothing'), 'check:news');
    if (problems.length) notifyError(problems, 'check:problems');
    this.cdr.detectChanges();
  }

  /** @returns why it could not be fetched, or nothing */
  private async fetchRepository(repo: Repository): Promise<string> {
    const name = repo.name || repo.code;
    try {
      const { eventId } = await this.easyInstallerService.updateRepository(repo.code, getContextPath(), getCSRFHeaders()) as InstallerResponse;
      // The other nodes of a cluster can need longer
      const status = eventId ? await this.process.waitForEvent(eventId) : 'SUCCESS';
      return status === 'FAILED' ? this.translation.translate('check.failed', { name, eventId: eventId ?? '' }) : '';
    } catch (error: any) {
      this.logger.error(`Failed to update repository '${repo.code}'`, error);
      return `${name}: ${getErrorMessage(error, this.translation.translate('check.error'))}`;
    }
  }

  async updateRepository(repo: Repository): Promise<void> {
    this.logger.debug(`Updating repository '${repo.code}' from the remote...`);
    this.busy = true;
    this.cdr.detectChanges();
    try {
      const response = await this.easyInstallerService.updateRepository(
        repo.code,
        getContextPath(),
        getCSRFHeaders()
      ) as InstallerResponse;
      notifyResponse(response, `update:${repo.code}`);
      this.logger.debug(`Updated repository '${repo.code}' from the remote.`);
    } catch (error: any) {
      handleApiError(error, 'Repositories', 'Failed to update repository', `update:${repo.code}`);
    } finally {
      // Also after an error, because the repository then says that its last update has failed
      await this.getRepositories();
      this.running.askAgain();
      this.busy = false;
      this.cdr.detectChanges();
    }
  }
}
