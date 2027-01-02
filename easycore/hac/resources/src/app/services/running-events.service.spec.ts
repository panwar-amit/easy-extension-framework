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
import { createMockExtension } from '../../test-utils';
import { ExtensionStoreService } from '../stores';
import { clearMessages, messages$ } from '../utils/notification.util';
import { EasyEventService } from './event';
import { RunningEventsService } from './running-events.service';

describe('RunningEventsService', () => {
  const event = { eventId: 'event-2', type: 'INSTALL_EXTENSION', repository: 'shop', extension: 'points', secondsSinceStart: 1, progress: 45, nodes: 2, nodesDone: 1 };
  let getRunningEvents: vi.Mock;
  let service: RunningEventsService;
  let store: ExtensionStoreService;
  let changes: number;
  let hidden: boolean;

  beforeEach(() => {
    vi.useFakeTimers();
    hidden = false;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    getRunningEvents = vi.fn().mockResolvedValue({ latestEventId: 'event-1', events: [] });
    TestBed.configureTestingModule({ providers: [{ provide: EasyEventService, useValue: { getRunningEvents } }] });
    service = TestBed.inject(RunningEventsService);
    store = TestBed.inject(ExtensionStoreService);
    store.setExtensions([createMockExtension({ id: 'points', lastEventStatus: 'SUCCESS' })], 'shop');
    store.setExtensions([createMockExtension({ id: 'points', lastEventStatus: 'SUCCESS' })], 'samples');
    changes = 0;
    service.changed$.subscribe(() => changes++);
  });

  afterEach(() => {
    service.stop();
    clearMessages();
    vi.useRealTimers();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('asks rarely while nothing runs, and often while something runs', async () => {
    await service.start();
    await vi.advanceTimersByTimeAsync(29_000);
    expect(getRunningEvents).toHaveBeenCalledTimes(1);
    expect(changes).toBe(0);

    getRunningEvents.mockResolvedValue({ latestEventId: 'event-2', events: [event] });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(getRunningEvents).toHaveBeenCalledTimes(2);
    // Somebody else has started it
    expect(changes).toBe(1);
    expect(store.extensions.map(({ repoCode, lastEventStatus, progressPercentage }) => [repoCode, lastEventStatus, `${progressPercentage}`]))
      .toEqual(expect.arrayContaining([['shop', 'RUNNING', '45'], ['samples', 'SUCCESS', expect.any(String)]]));

    await vi.advanceTimersByTimeAsync(6_000);
    expect(getRunningEvents).toHaveBeenCalledTimes(4);
    expect(changes).toBe(1);

    getRunningEvents.mockResolvedValue({ latestEventId: 'event-2', events: [] });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(changes).toBe(2);
  });

  it('notices an action that has started and ended between two requests', async () => {
    await service.start();
    getRunningEvents.mockResolvedValue({ latestEventId: 'event-9', events: [] });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(changes).toBe(1);
  });

  it('asks nothing while nobody sees the page, and at once when it is seen again', async () => {
    await service.start();
    hidden = true;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(getRunningEvents).toHaveBeenCalledTimes(1);
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(getRunningEvents).toHaveBeenCalledTimes(2);
  });

  it('tells once that the list shows an event that has ended', async () => {
    store.setExtensions([createMockExtension({ id: 'points', lastEventStatus: 'RUNNING', lastEventId: 'event-1' })], 'shop');
    await service.start();
    expect(changes).toBe(1);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(changes).toBe(1);
  });

  it('does not tell a change after an action of the page itself', async () => {
    await service.start();
    getRunningEvents.mockResolvedValue({ latestEventId: 'event-2', events: [event] });
    service.askAgain();
    await vi.advanceTimersByTimeAsync(0);
    expect(getRunningEvents).toHaveBeenCalledTimes(2);
    expect(changes).toBe(0);
  });

  it('ignores an older answer', async () => {
    let answer: (value: unknown) => void = () => {};
    getRunningEvents.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    service.start();
    service.askAgain();
    await vi.advanceTimersByTimeAsync(0);
    answer({ latestEventId: 'event-2', events: [event] });
    await vi.advanceTimersByTimeAsync(0);
    expect(store.isAnyEventRunning).toBe(false);
  });

  it('asks less often after errors, and tells a lost connection only while something runs', async () => {
    let shown: string[] = [];
    messages$.subscribe((messages) => (shown = messages.flatMap(({ lines }) => lines)));
    getRunningEvents.mockRejectedValue(new TypeError('Failed to fetch'));
    await service.start();
    expect(shown).toEqual([]);

    getRunningEvents.mockResolvedValue({ latestEventId: 'event-2', events: [event] });
    await vi.advanceTimersByTimeAsync(30_000);
    getRunningEvents.mockRejectedValue(new TypeError('Failed to fetch'));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(shown.join()).toContain('The connection was lost');
    const calls = getRunningEvents.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(getRunningEvents).toHaveBeenCalledTimes(calls);
    getRunningEvents.mockResolvedValue({ latestEventId: 'event-2', events: [event] });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(shown).toEqual([]);
  });

  it('stops', async () => {
    await service.start();
    service.stop();
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(getRunningEvents).toHaveBeenCalledTimes(1);
  });
});
