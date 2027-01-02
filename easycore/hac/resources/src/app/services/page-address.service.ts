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

import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { getContextPath } from '../utils';

export type PageName = 'extensions' | 'repositories';

/** An extension is only known by its id together with its repository */
export interface ExtensionAddress {
  repository: string;
  id: string;
}

/** What the list of extensions shows. Empty for its usual state */
export interface ListState {
  search: string;
  filter: string;
  /** A column, with "-" before it for descending */
  sort: string;
}

/** What a page shows. It is in the query of its address, so that a link, a reload and "back" show the same */
export interface PageAddress extends ListState {
  /** The chosen repository, empty for all or the first one */
  repository: string;
  /** The extension whose details are open */
  extension: ExtensionAddress | null;
}

const EMPTY: PageAddress = { repository: '', search: '', filter: '', sort: '', extension: null };

@Injectable({ providedIn: 'root' })
export class PageAddressService implements OnDestroy {
  private readonly state = new BehaviorSubject<PageAddress>(readAddress(window.location.search));
  readonly state$ = this.state.asObservable();
  private readonly popHandler = () => {
    this.moved = true;
    this.state.next(readAddress(window.location.search));
  };

  constructor() {
    window.addEventListener('popstate', this.popHandler);
  }

  ngOnDestroy(): void {
    window.removeEventListener('popstate', this.popHandler);
  }

  get current(): PageAddress {
    return this.state.value;
  }

  /** The user has gone somewhere else on this page */
  moved = false;

  /** The page that is open */
  page: PageName = 'repositories';

  /** Shows something else on this page. Each change is a step for "back", but not each letter of a search. */
  change(changes: Partial<PageAddress>): void {
    const next = { ...this.state.value, ...changes };
    const query = writeAddress(next);
    if (query === writeAddress(this.state.value)) return;
    this.moved = true;
    const typing = Object.keys(changes).join() === 'search' && !!this.state.value.search;
    window.history[typing ? 'replaceState' : 'pushState'](null, '', window.location.pathname + query);
    this.state.next(next);
  }

  href(page: PageName, address: Partial<PageAddress> = {}): string {
    return `${getContextPath()}/easyhac/${page}/${writeAddress({ ...EMPTY, ...address })}`;
  }
}

/** The values can be anything that somebody has written into a link, so they are only compared and shown as text. */
export function readAddress(query: string): PageAddress {
  const params = new URLSearchParams(query);
  const extension = params.get('extension') ?? '';
  // The code of a repository can have a slash, an id can't
  const slash = extension.lastIndexOf('/');
  return {
    repository: params.get('repository') ?? '',
    search: params.get('search') ?? '',
    filter: params.get('filter') ?? '',
    sort: params.get('sort') ?? '',
    extension: slash > 0 && slash < extension.length - 1 ? { repository: extension.slice(0, slash), id: extension.slice(slash + 1) } : null,
  };
}

function writeAddress({ repository, search, filter, sort, extension }: PageAddress): string {
  const params = new URLSearchParams();
  if (repository) params.set('repository', repository);
  if (search) params.set('search', search);
  if (filter) params.set('filter', filter);
  if (sort) params.set('sort', sort);
  if (extension) params.set('extension', `${extension.repository}/${extension.id}`);
  const query = params.toString();
  return query ? `?${query}` : '';
}
