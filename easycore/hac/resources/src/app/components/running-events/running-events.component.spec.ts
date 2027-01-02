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

import { TestBed } from '@angular/core/testing';
import { createMockExtension } from '../../../test-utils';
import { AppEvent } from '../../constants';
import { RunningEventsComponent } from './running-events.component';

describe('RunningEventsComponent', () => {
  const event = { eventId: 'event-1', type: 'INSTALL_EXTENSION', repository: 'shop', extension: 'orders', user: 'admin', secondsSinceStart: 20, progress: 45, nodes: 5, nodesDone: 2 };

  const show = (events: any[], installed = true): HTMLElement[] => {
    const fixture = TestBed.createComponent(RunningEventsComponent);
    fixture.componentRef.setInput('repositories', [{ code: 'shop', name: 'Shop extensions', validated: true }]);
    fixture.componentRef.setInput('extensions', [createMockExtension({ id: 'orders', name: 'Order Export', repoCode: 'shop', installed, version: { available: '1.2.0', installed: '1.1.0' } })]);
    fixture.componentRef.setInput('events', events);
    fixture.detectChanges();
    return [...fixture.nativeElement.querySelectorAll('.easy-running')];
  };
  const text = (element: HTMLElement) => element.textContent?.replace(/\s+/g, ' ').trim();

  afterEach(() => TestBed.resetTestingModule());

  it('says what runs, who has started it and how many nodes are done', () => {
    expect(show([event]).map(text)).toEqual([
      'Order Export is being upgraded to 1.2.0 Started by admin 20 seconds ago. 2 of 5 nodes are done. Other actions on Shop extensions wait until it is done. Follow',
    ]);
  });

  it.each([
    [{ ...event, secondsSinceStart: 200, nodes: 1 }, false, 'Order Export is being installed Started by admin 3 minutes ago. Other'],
    [{ ...event, type: 'UNINSTALL_EXTENSION', user: null }, true, 'Order Export is being uninstalled Started 20 seconds ago.'],
    [{ ...event, type: 'UPDATE_REPOSITORY', extension: null }, true, 'Shop extensions is being fetched from its source'],
    [{ ...event, extension: 'gone' }, true, 'gone is being installed'],
  ])('has a text for %o', (running, installed, expected) => expect(text(show([running], installed)[0])).toContain(expected));

  it('shows one event for all extensions of a repository, and none of a node that starts', () => {
    const all = show([{ ...event, eventId: 'all', type: 'INSTALL_REPOSITORY', extension: null }, event, { ...event, repository: 'other', startup: true }]);
    expect(all.map(text)).toEqual([expect.stringContaining('All extensions of Shop extensions are being installed')]);
  });

  it('opens the event', () => {
    const opened = vi.fn();
    document.addEventListener(AppEvent.EVENT_DETAILS_OPEN, opened);
    (show([event])[0].querySelector('.easy-running-follow') as HTMLElement).click();
    document.removeEventListener(AppEvent.EVENT_DETAILS_OPEN, opened);
    expect(opened.mock.calls[0][0].detail).toEqual({ eventId: 'event-1' });
  });
});
