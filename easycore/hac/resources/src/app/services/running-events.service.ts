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

import { Injectable, OnDestroy, inject } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { RunningEvent, RunningEvents } from '../models';
import { ExtensionStoreService } from '../stores';
import { CONNECTION_MESSAGE, clearMessages, createLogger, getCSRFHeaders, getContextPath, isConnectionError, notifyConnectionLost } from '../utils';
import { EasyEventService } from './event';

const RUNNING_INTERVAL_MS = 3_000;
const IDLE_INTERVAL_MS = 30_000;
const logger = createLogger('RunningEvents');

/**
 * Asks the server what is running in the cluster, whoever has started it: often while something runs, rarely otherwise, and never while
 * nobody can see the page.
 */
@Injectable({ providedIn: 'root' })
export class RunningEventsService implements OnDestroy {
  private readonly events = new BehaviorSubject<RunningEvent[]>([]);
  readonly events$ = this.events.asObservable();
  /** Something has started or ended, so the list of extensions is not the newest one */
  readonly changed$ = new Subject<void>();

  private readonly eventService = inject(EasyEventService);
  private readonly extensionStore = inject(ExtensionStoreService);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private started = false;
  /** Only the answer of the last request counts */
  private request = 0;
  private failures = 0;
  private lastState: string | undefined;
  private lastUnknown = '';
  private readonly visibilityHandler = () => {
    if (this.started && !document.hidden) this.ask();
  };

  ngOnDestroy(): void {
    this.stop();
  }

  start(): Promise<void> {
    if (!this.started) document.addEventListener('visibilitychange', this.visibilityHandler);
    this.started = true;
    return this.ask();
  }

  stop(): void {
    this.started = false;
    this.request++;
    clearTimeout(this.timer);
    document.removeEventListener('visibilitychange', this.visibilityHandler);
  }

  /** After an action of this page, which has already read its extensions again */
  askAgain(): void {
    if (!this.started) return;
    this.lastState = undefined;
    this.ask();
  }

  private async ask(): Promise<void> {
    clearTimeout(this.timer);
    if (document.hidden) return;
    const request = ++this.request;
    try {
      const answer = await this.eventService.getRunningEvents(getContextPath(), getCSRFHeaders()) as RunningEvents;
      if (request !== this.request) return;
      this.failures = 0;
      clearMessages(CONNECTION_MESSAGE);
      this.accept(answer);
    } catch (error: any) {
      if (request !== this.request) return;
      this.failures++;
      logger.debug('Failed to read the running events', error);
      if (this.isBusy && isConnectionError(error)) notifyConnectionLost();
    }
    const interval = this.isBusy ? RUNNING_INTERVAL_MS : IDLE_INTERVAL_MS;
    this.timer = setTimeout(() => this.ask(), Math.min(IDLE_INTERVAL_MS, interval * 2 ** this.failures));
  }

  private get isBusy(): boolean {
    return this.events.value.length > 0 || this.extensionStore.isAnyEventRunning;
  }

  private accept({ latestEventId, events = [] }: RunningEvents): void {
    const state = [latestEventId, ...events.map(({ eventId }) => eventId)].join();
    const changed = this.lastState !== undefined && this.lastState !== state;
    this.lastState = state;
    this.events.next(events);
    // The list can be older than this answer and show an event that has ended
    const running = new Set(events.map(({ repository, extension }) => `${repository}/${extension}`));
    const unknown = this.extensionStore.extensions
      .filter(({ lastEventStatus, repoCode, id }) => lastEventStatus === 'RUNNING' && !running.has(`${repoCode}/${id}`))
      .map(({ lastEventId, id }) => lastEventId ?? id).join();
    const ended = unknown !== '' && unknown !== this.lastUnknown;
    this.lastUnknown = unknown;
    this.extensionStore.showRunning(events);
    if (changed || ended) this.changed$.next();
  }
}
