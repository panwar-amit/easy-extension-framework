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

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMockExtension } from '../../../test-utils';
import { AppEvent } from '../../constants';
import { Extension } from '../../models';
import { AccessService, PageAddressService } from '../../services';
import { ExtensionListComponent } from './extension-list.component';

describe('ExtensionListComponent', () => {
  let fixture: ComponentFixture<ExtensionListComponent>;
  let element: HTMLElement;

  const extension = (id: string, more: Partial<Extension> = {}) =>
    createMockExtension({ id, name: `Name of ${id}`, description: '', repoCode: 'shop', installed: false, updateAvailable: false, orphaned: false, lastEventStatus: undefined, configurationSchema: null, system: false, tags: [], authors: [], ...more });
  const set = (inputs: Record<string, unknown>) => {
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
  };
  const state = (more = {}) => ({ search: '', filter: '', sort: '', ...more });
  const names = () => [...element.querySelectorAll('.ext-name a')].map((link) => link.textContent);
  const step = (row = 0) => element.querySelectorAll('.ext-row')[row].querySelector('.ext-step') as any;

  beforeEach(() => {
    window.history.replaceState(null, '', '/easyhac/extensions/');
    TestBed.configureTestingModule({ imports: [ExtensionListComponent] });
    TestBed.inject(PageAddressService).page = 'extensions';
    fixture = TestBed.createComponent(ExtensionListComponent);
    element = fixture.nativeElement;
  });

  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('shows each extension with its status in words, its versions and the next step', () => {
    set({
      repositoryNames: { shop: 'Shop extensions' },
      extensions: [extension('points', { installed: true, updateAvailable: true, version: { installed: '1.0.0', available: '1.1.0' } })],
    });
    expect([...element.querySelectorAll('.ext-row td')].map((cell) => cell.textContent?.replace(/\s+/g, ' ').trim()))
      .toEqual(['Name of points', '↑ Update available', '1.0.0', '1.1.0', 'Shop extensions', 'Upgrade']);
    expect(element.querySelector('.ext-name a')?.getAttribute('href')).toBe('/test-context/easyhac/extensions/?extension=shop%2Fpoints');
  });

  it('has no column for the repository on the page of one repository', () => {
    set({ extensions: [extension('points')] });
    expect([...element.querySelectorAll('th')].map((cell) => cell.textContent?.trim())).toEqual(['Extension', 'Status', 'Installed', 'Available', 'Next step']);
  });

  it('filters, with the numbers of what the search finds', () => {
    const chosen = vi.fn();
    fixture.componentInstance.changed.subscribe(chosen);
    set({ extensions: [extension('tax'), extension('points', { installed: true }), extension('taxi', { lastEventStatus: 'FAILED' })], state: state({ search: 'tax' }) });
    const filters = () => [...element.querySelectorAll<HTMLElement>('.ext-filter')].map((button) => `${button.textContent?.trim()} ${button.getAttribute('aria-pressed')}`);
    expect(filters()).toEqual(['All 2 true', 'Needs attention 1 false', 'Updates 0 false', 'Installed 0 false', 'Not installed 2 false']);
    (element.querySelectorAll('.ext-filter')[1] as HTMLElement).click();
    (element.querySelectorAll('.ext-filter')[0] as HTMLElement).click();
    expect(chosen.mock.calls).toEqual([[{ filter: 'attention' }], [{ filter: '' }]]);
    set({ state: state({ filter: 'attention' }) });
    expect(names()).toEqual(['Name of taxi']);
    expect(filters()[1]).toBe('Needs attention 1 true');
  });

  it('sorts by the headers and says so', () => {
    const chosen = vi.fn();
    fixture.componentInstance.changed.subscribe(chosen);
    set({ extensions: [extension('b', { lastEventStatus: 'FAILED' }), extension('a')] });
    const sorted = () => [...element.querySelectorAll('th')].map((cell) => cell.getAttribute('aria-sort')).filter(Boolean);
    const [name, status] = element.querySelectorAll<HTMLElement>('.ext-sort');
    expect(names()).toEqual(['Name of b', 'Name of a']);
    expect(sorted()).toEqual(['ascending']);
    status.click();
    name.click();
    set({ state: state({ sort: 'name' }) });
    expect(names()).toEqual(['Name of a', 'Name of b']);
    name.click();
    expect(chosen.mock.calls).toEqual([[{ sort: '-status' }], [{ sort: 'name' }], [{ sort: '-name' }]]);
  });

  it('changes the direction with two clicks before the page has answered', () => {
    const chosen = vi.fn();
    fixture.componentInstance.changed.subscribe(chosen);
    set({ extensions: [extension('a')] });
    const name = element.querySelector('.ext-sort') as HTMLElement;
    name.click();
    name.click();
    expect(chosen.mock.calls).toEqual([[{ sort: 'name' }], [{ sort: '-name' }]]);
  });

  it('shows 50, then 50 more, and begins again with another search', () => {
    set({ extensions: Array.from({ length: 120 }, (_, i) => extension(`e${i}`)) });
    expect(names()).toHaveLength(50);
    expect(element.querySelector('.ext-more')?.textContent).toContain('50 of 120 shown');
    (element.querySelector('.ext-more ui5-button') as HTMLElement).click();
    fixture.detectChanges();
    expect(names()).toHaveLength(100);
    set({ state: state({ search: 'name' }) });
    expect(names()).toHaveLength(50);
  });

  it('tells the number of results when the typing has stopped', () => {
    vi.useFakeTimers();
    set({ extensions: [extension('tax'), extension('taxi')] });
    const status = () => element.querySelector('[role=status]')?.textContent?.trim();
    for (const search of ['t', 'ta', 'taxi']) set({ state: state({ search }) });
    vi.advanceTimersByTime(600);
    expect(status()).toBe('');
    vi.advanceTimersByTime(200);
    expect(status()).toBe('1 extension found');
  });

  it.each([
    [{ search: 'zzz' }, 'No extension matches "zzz"'],
    [{ filter: 'updates' }, 'No updates'],
    [{ filter: 'attention' }, 'Nothing needs attention'],
  ])('says that there is nothing for %o', (more, expected) => {
    const showAll = vi.fn();
    fixture.componentInstance.showAll.subscribe(showAll);
    set({ extensions: [extension('tax')], state: state(more) });
    expect(element.querySelector('.easy-state')?.textContent).toContain(expected);
    (element.querySelector('.easy-state-clear') as HTMLElement).click();
    expect(showAll).toHaveBeenCalledTimes(1);
  });

  describe('next step', () => {
    const events: [string, any][] = [];
    const listener = (event: Event) => events.push([event.type, (event as CustomEvent).detail]);

    beforeEach(() => {
      events.length = 0;
      for (const name of [AppEvent.EVENT_DETAILS_OPEN, AppEvent.INSTALL_WIZARD_OPEN]) document.addEventListener(name, listener);
    });
    afterEach(() => {
      for (const name of [AppEvent.EVENT_DETAILS_OPEN, AppEvent.INSTALL_WIZARD_OPEN]) document.removeEventListener(name, listener);
    });

    it.each([[{}], [{ installed: true, updateAvailable: true }]])('starts at once for %o', (more) => {
      const started = vi.fn();
      fixture.componentInstance.action.subscribe(started);
      set({ extensions: [extension('tax', { repoCode: 'samples', ...more })] });
      step().click();
      expect(started).toHaveBeenCalledWith({ extensionId: 'tax', eventType: 'INSTALL_EXTENSION', repoCode: 'samples' });
    });

    it('opens the wizard for settings', () => {
      set({ extensions: [extension('tax', { configurationSchema: { type: 'object' } })] });
      expect(step().textContent.trim()).toBe('Install…');
      step().click();
      expect(events).toMatchObject([[AppEvent.INSTALL_WIZARD_OPEN, { extensionId: 'tax', repoCode: 'shop' }]]);
    });

    it.each([[{ system: true }], [{ missingRequirements: ['x'] }], [{ installed: true, lastEventStatus: 'FAILED' as const }], [{ installed: true, lastEventStatus: 'WARNING' as const }]])('opens the page of the extension for %o', (more) => {
      set({ extensions: [extension('tax', more)] });
      step().click();
      expect(TestBed.inject(PageAddressService).current.extension).toEqual({ repository: 'shop', id: 'tax' });
    });

    it('opens the log of a running event', () => {
      set({ extensions: [extension('tax', { installed: true, lastEventStatus: 'RUNNING' })] });
      step().click();
      expect(events).toEqual([[AppEvent.EVENT_DETAILS_OPEN, { extensionId: 'tax', repoCode: 'shop' }]]);
    });

    it('waits for another action in the same repository only', () => {
      set({
        busyRepositories: new Set(['shop']),
        extensions: [extension('a'), extension('b', { repoCode: 'samples' }), extension('c', { installed: true, lastEventStatus: 'WARNING' })],
      });
      expect([0, 1, 2].map((row) => [step(row).textContent.trim(), step(row).disabled])).toEqual([['See the warning', false], ['Install', true], ['Install', false]]);
    });

    it('starts nothing for a user who may only look', () => {
      TestBed.inject(AccessService).readOnly = true;
      set({ extensions: [extension('a'), extension('b', { installed: true, lastEventStatus: 'FAILED' })] });
      expect([...element.querySelectorAll('.ext-step')].map((button) => button.textContent?.trim())).toEqual(['See what failed']);
    });
  });
});
