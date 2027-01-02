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

import { Component, CUSTOM_ELEMENTS_SCHEMA, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, ViewEncapsulation, ChangeDetectorRef, inject } from '@angular/core';
import { TranslatePipe } from '../../i18n';
import { Extension } from '../../models';
import { AccessService, ExtensionAction, ExtensionActionService, ListState, PageAddressService } from '../../services';
import { ExtensionFilter, ExtensionStatus, FILTERS, NextStep, SortColumn, matchesFilter, matchesSearch, nextStepOf, readSort, sortExtensions, statusKey, statusOf, versionsOf } from '../../utils';

const PAGE_SIZE = 50;
/** So that a screen reader is not interrupted with each letter */
const ANNOUNCE_DELAY_MS = 700;
const SYMBOLS: Record<ExtensionStatus, string> = { failed: '✕', running: '↻', update: '↑', warning: '!', gone: '!', notInstalled: '–', upToDate: '✓' };

export interface ListAction extends ExtensionAction {
  repoCode: string;
}

interface Row {
  key: string;
  extension: Extension;
  repository: string;
  status: ExtensionStatus;
  statusKey: string;
  installed: string;
  available: string;
  nextStep: NextStep;
  /** Another action on the repository has to end first */
  waits: boolean;
}

/** A table of extensions with a search, filters and the next step of each one. What it shows is in the address of the page */
@Component({
  selector: 'app-extension-list',
  standalone: true,
  imports: [TranslatePipe],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  encapsulation: ViewEncapsulation.None,
  templateUrl: './extension-list.component.html',
  styleUrl: './extension-list.component.scss',
})
export class ExtensionListComponent implements OnChanges, OnDestroy {
  @Input() extensions: Extension[] = [];
  /** By their codes. The column is only shown with names */
  @Input() repositoryNames: Record<string, string> = {};
  @Input() state: ListState = { search: '', filter: '', sort: '' };
  /** The codes of the repositories in which an action is running */
  @Input() busyRepositories: ReadonlySet<string> = new Set();

  @Output() readonly changed = new EventEmitter<Partial<ListState>>();
  /** The user wants to see all extensions again */
  @Output() readonly showAll = new EventEmitter<void>();
  @Output() readonly action = new EventEmitter<ListAction>();

  protected readonly symbols = SYMBOLS;
  protected readonly address = inject(PageAddressService);
  private readonly access = inject(AccessService);
  private readonly actions = inject(ExtensionActionService);
  private readonly cdr = inject(ChangeDetectorRef);
  private announceTimer: ReturnType<typeof setTimeout> | undefined;

  rows: Row[] = [];
  total = 0;
  limit = PAGE_SIZE;
  filter: ExtensionFilter = 'all';
  filters: { name: ExtensionFilter; count: number }[] = [];
  announced: number | null = null;

  get showsRepository(): boolean {
    return Object.keys(this.repositoryNames).length > 0;
  }

  ngOnChanges(changes: SimpleChanges): void {
    const state = changes['state'];
    if (state && (state.previousValue?.search !== this.state.search || state.previousValue?.filter !== this.state.filter)) {
      this.limit = PAGE_SIZE;
      if (!state.firstChange) this.announce();
    }
    this.showRows();
  }

  ngOnDestroy(): void {
    clearTimeout(this.announceTimer);
  }

  searchFor(event: Event): void {
    this.change({ search: (event.target as HTMLInputElement).value });
  }

  choose(filter: ExtensionFilter): void {
    this.change({ filter: filter === 'all' ? '' : filter });
  }

  sortBy(column: SortColumn): void {
    const current = readSort(this.state.sort);
    this.change({ sort: current.column === column && !current.descending ? `-${column}` : column });
  }

  sorted(column: SortColumn): 'ascending' | 'descending' | null {
    const current = readSort(this.state.sort);
    if (current.column !== column) return null;
    return current.descending ? 'descending' : 'ascending';
  }

  showMore(): void {
    this.limit += PAGE_SIZE;
    this.showRows();
  }

  href({ id, repoCode = '' }: Extension): string {
    const { repository, search, filter, sort } = this.address.current;
    return this.address.href(this.address.page, { repository, search, filter, sort, extension: { repository: repoCode, id } });
  }

  open(event: MouseEvent, extension: Extension): void {
    // The browser opens a new tab or window
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    this.openDetails(extension);
  }

  take({ extension, nextStep }: Row): void {
    const repoCode = extension.repoCode ?? '';
    if (nextStep === 'seeFailure' || nextStep === 'seeWarning' || nextStep === 'follow') {
      this.actions.openEventDetails(extension, repoCode);
    } else if (nextStep === 'seeRequirements' || extension.system) {
      this.openDetails(extension);
    } else {
      // It opens the wizard if the extension has settings
      const start = new EventEmitter<CustomEvent>();
      start.subscribe(({ detail }) => this.action.emit({ ...detail, repoCode }));
      this.actions.install(extension, repoCode, start);
    }
  }

  private openDetails({ id, repoCode = '' }: Extension): void {
    this.address.change({ extension: { repository: repoCode, id } });
  }

  /** Remembers it at once, because the page only answers with the next frame and a second click can come before */
  private change(changes: Partial<ListState>): void {
    this.state = { ...this.state, ...changes };
    this.changed.emit(changes);
  }

  private showRows(): void {
    const { search, filter, sort } = this.state;
    this.filter = FILTERS.find((name) => name === filter) ?? 'all';
    const found = this.extensions.filter((extension) => matchesSearch(extension, search));
    this.filters = FILTERS.map((name) => ({ name, count: found.filter((extension) => matchesFilter(extension, name)).length }));
    const matching = sortExtensions(found.filter((extension) => matchesFilter(extension, this.filter)), sort, this.repositoryNames);
    this.total = matching.length;
    this.rows = matching.slice(0, this.limit).map((extension) => ({
      key: `${extension.repoCode}/${extension.id}`,
      extension,
      repository: this.repositoryNames[extension.repoCode ?? ''] ?? '',
      status: statusOf(extension),
      statusKey: statusKey(extension),
      ...versionsOf(extension),
      nextStep: nextStepOf(extension, this.access.readOnly),
      waits: this.busyRepositories.has(extension.repoCode ?? ''),
    }));
  }

  private announce(): void {
    clearTimeout(this.announceTimer);
    this.announceTimer = setTimeout(() => {
      this.announced = this.total;
      this.cdr.detectChanges();
    }, ANNOUNCE_DELAY_MS);
  }
}
