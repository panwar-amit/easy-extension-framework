/*
 * [y] hybris Platform
 *
 * Copyright (c) 2027 SAP SE or an SAP affiliate company. All rights reserved.
 *
 * This software is the confidential and proprietary information of SAP
 * ("Confidential Information"). You shall not disclose such Confidential
 * Information and shall use it only in accordance with the terms of the
 * license agreement you entered into with SAP.
 */

import { ChangeDetectorRef, Component, CUSTOM_ELEMENTS_SCHEMA, ElementRef, EventEmitter, Input, OnChanges, OnDestroy, OnInit, Output, SimpleChanges, ViewEncapsulation, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { AppEvent } from '../../constants';
import { TimePipe, TranslatePipe } from '../../i18n';
import type { Extension, ExtensionDetails, ExtensionNode, Repository, Requirement } from '../../models';
import { AccessService, EasyExtensionService, ExtensionAction, ExtensionActionService, ExtensionAddress, ExtensionProcessService, PageAddressService, RepositoryService, RunningEventsService } from '../../services';
import { ExtensionStoreService } from '../../stores';
import { Failure, OfferedAction, actionsOf, createLogger, failureOf, getCSRFHeaders, getContextPath, getErrorMessage, handleApiError, missingOf, releaseChange, statusKey, statusOf, versionsOf, webAddress } from '../../utils';

const logger = createLogger('ExtensionPage');

const NODE_STYLES: Record<string, string> = { SUCCESS: 'upToDate', WARNING: 'warning', FAILED: 'failed', RUNNING: 'running' };

/** All about the extension that the address of the page names. Its parts come from one answer, so they always belong together */
@Component({
  selector: 'app-extension-page',
  standalone: true,
  imports: [TimePipe, TranslatePipe],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  encapsulation: ViewEncapsulation.None,
  templateUrl: './extension-page.component.html',
  styleUrl: './extension-page.component.scss',
})
export class ExtensionPageComponent implements OnInit, OnChanges, OnDestroy {
  @Input() shown!: ExtensionAddress;
  @Input() repositories: Repository[] = [];
  /** The repositories in which an action is running */
  @Input() busyRepositories: ReadonlySet<string> = new Set();

  /** The user wants to fetch the repository */
  @Output() readonly fetchRepository = new EventEmitter<Repository>();

  details: ExtensionDetails | null = null;
  loadError = '';
  loading = false;
  actions: OfferedAction[] = [];
  missing: Requirement[] = [];
  failure: Failure | null = null;
  warnings: ExtensionNode[] = [];
  documentation: string | null = null;
  releases: string[] = [];
  release = '';
  releasesRead = false;
  /** An action of this page was sent and has no answer yet */
  starting = false;

  protected readonly nodeStyle = NODE_STYLES;
  protected readonly access = inject(AccessService);
  protected readonly address = inject(PageAddressService);
  private readonly extensionService = inject(EasyExtensionService);
  private readonly repositoryService = inject(RepositoryService);
  private readonly actionService = inject(ExtensionActionService);
  private readonly process = inject(ExtensionProcessService);
  private readonly extensionStore = inject(ExtensionStoreService);
  private readonly running = inject(RunningEventsService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly subscriptions = new Subscription();
  private readonly refreshHandler = (event: Event) => this.refresh((event as CustomEvent).detail?.repoCode);
  private destroyed = false;
  /** Something has changed while the details were being read */
  private outdated = false;
  /** Only the answer for the extension that is still shown counts */
  private request = 0;

  get extension(): Extension {
    return this.details!.extension;
  }

  get repository(): Repository | undefined {
    return this.repositories.find(({ code }) => code === this.shown.repository);
  }

  get repositoryName(): string {
    return this.nameOf(this.shown.repository);
  }

  get status(): string {
    return this.hasNewerRelease ? 'update' : statusOf(this.extension);
  }

  get statusKey(): string {
    return this.hasNewerRelease ? 'status.update' : statusKey(this.extension);
  }

  /** The repository has not moved to it yet, so only the releases tell it */
  private get hasNewerRelease(): boolean {
    return statusOf(this.extension) === 'upToDate' && this.releases.length > 0 && releaseChange(this.extension, this.releases, this.releases[0]) === 'upgrade';
  }

  get versions(): { installed: string; available: string } {
    return versionsOf(this.extension);
  }

  /** Why the actions that change something are off */
  get waits(): boolean {
    return this.starting || this.busyRepositories.has(this.shown.repository);
  }

  get needsInstallation(): boolean {
    return this.missing.some(({ state }) => state === 'NOT_INSTALLED');
  }

  /** They have an update after the repository has moved to another release */
  get otherInstalled(): number {
    return this.extensionStore.extensions.filter(({ repoCode, id, installed }) => installed && repoCode === this.shown.repository && id !== this.shown.id).length;
  }

  ngOnInit(): void {
    // The list is read again when something starts or ends, and while it is running
    this.subscriptions.add(this.extensionStore.extensions$.subscribe(() => this.load()));
    document.addEventListener(AppEvent.EXTENSION_REFRESH, this.refreshHandler);
  }

  ngOnChanges(changes: SimpleChanges): void {
    const { previousValue: previous } = changes['shown'] ?? {};
    if (!changes['shown'] || (previous?.repository === this.shown.repository && previous?.id === this.shown.id)) return;
    this.details = null;
    this.loadError = '';
    this.loading = false;
    this.releases = [];
    this.release = '';
    this.releasesRead = false;
    this.request++;
    this.load();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.subscriptions.unsubscribe();
    document.removeEventListener(AppEvent.EXTENSION_REFRESH, this.refreshHandler);
  }

  async load(): Promise<void> {
    if (this.loading) {
      this.outdated = true;
      return;
    }
    const request = this.request;
    const first = !this.details;
    this.loading = true;
    // All changes of this moment need only one request
    await Promise.resolve();
    do {
      this.outdated = false;
      try {
        const details = await this.extensionService.getDetails(this.shown.repository, this.shown.id, getContextPath(), getCSRFHeaders());
        if (request !== this.request || this.destroyed) return;
        this.show(details);
        this.loadError = '';
      } catch (error: any) {
        if (request !== this.request || this.destroyed) return;
        logger.error('Failed to read the extension', error);
        this.loadError = getErrorMessage(error, 'Failed to read the extension');
      }
    } while (this.outdated);
    this.loading = false;
    this.cdr.detectChanges();
    // A screen reader says where a link has led to. The first page of the browser reads itself
    if (first && this.address.moved) this.element.nativeElement.querySelector<HTMLElement>('h1')?.focus();
  }

  take({ action }: OfferedAction): void {
    const { extension } = this;
    const repoCode = this.shown.repository;
    const start = new EventEmitter<CustomEvent>();
    start.subscribe(({ detail }) => this.perform(detail));
    switch (action) {
      case 'follow':
        return this.openLog();
      case 'reload':
        return this.actionService.reload(extension, repoCode);
      case 'uninstall':
        return this.actionService.uninstall(extension, repoCode);
      case 'downgrade':
        return this.actionService.downgradeToRelease(extension, this.release, repoCode, start);
      default:
        // The repository only moves if it has another release
        if (extension.system && this.release && this.release !== extension.revision?.available) this.actionService.updateToRelease(extension, this.release, start);
        else this.actionService.install(extension, repoCode, start);
    }
  }

  reload(): void {
    this.actionService.reload(this.extension, this.shown.repository);
  }

  openLog(): void {
    document.dispatchEvent(new CustomEvent(AppEvent.EVENT_DETAILS_OPEN, { detail: { eventId: this.details?.lastEvent?.eventId } }));
  }

  chooseRelease(event: Event): void {
    this.release = (event.target as HTMLSelectElement).value;
    this.showActions();
  }

  /** What follows the name of a release in the list */
  releaseNote(release: string): string {
    const installed = this.extension.installed ? this.releases.indexOf(this.extension.revision?.installed ?? '') : -1;
    const index = this.releases.indexOf(release);
    if (index === installed) return 'release.installed';
    if (index === 0) return 'release.newest';
    return installed >= 0 && index > installed ? 'release.older' : '';
  }

  nameOf(repository: string | null | undefined): string {
    return this.repositories.find(({ code }) => code === repository)?.name || repository || '';
  }

  href(extension: ExtensionAddress | null): string {
    return this.address.href(this.address.page, { ...this.address.current, ...this.target(extension) });
  }

  go(event: MouseEvent, extension: ExtensionAddress | null): void {
    // The browser opens a new tab or window
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    this.address.change(this.target(extension));
  }

  requirementAddress({ repository, id }: Requirement): ExtensionAddress {
    return { repository: repository ?? '', id };
  }

  /** The page of the repositories shows one repository at a time */
  private target(extension: ExtensionAddress | null) {
    const repository = (extension ?? this.shown).repository;
    return this.address.page === 'repositories' ? { extension, repository } : { extension };
  }

  private show(details: ExtensionDetails): void {
    this.details = details;
    this.missing = missingOf(details);
    this.failure = failureOf(details);
    this.warnings = details.lastEvent?.status === 'WARNING' ? details.lastEvent.nodes.filter(({ status }) => status === 'WARNING') : [];
    this.documentation = webAddress(details.extension.documentation);
    this.showActions();
    if (details.extension.system && !this.access.readOnly && !this.releasesRead) this.readReleases();
  }

  private showActions(): void {
    this.actions = actionsOf(this.details!, this.access.readOnly, this.releases, this.release);
  }

  private async readReleases(): Promise<void> {
    this.releasesRead = true;
    const request = this.request;
    try {
      const releases = await this.repositoryService.getReleases(this.shown.repository, getContextPath(), getCSRFHeaders());
      if (request !== this.request || this.destroyed) return;
      this.releases = Array.isArray(releases) ? releases as string[] : [];
      this.release = this.releases[0] ?? '';
      this.showActions();
    } catch (error: any) {
      if (request !== this.request || this.destroyed) return;
      handleApiError(error, 'ExtensionPage', 'Failed to retrieve releases', `releases:${this.shown.repository}`);
    }
    this.cdr.detectChanges();
  }

  private async perform(action: ExtensionAction): Promise<void> {
    // A second click must not start the action again
    if (this.starting) return;
    const { repository } = this.shown;
    this.starting = true;
    this.cdr.detectChanges();
    await this.process.perform(repository, action, () => this.process.refresh(repository));
    this.starting = false;
    if (!this.destroyed) this.cdr.detectChanges();
  }

  /** A dialog has started an action for an extension */
  private async refresh(repoCode: string | undefined): Promise<void> {
    if (!repoCode) return;
    await this.process.refresh(repoCode);
    this.running.askAgain();
  }
}
