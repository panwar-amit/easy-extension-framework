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

import { Component, CUSTOM_ELEMENTS_SCHEMA, Input, OnChanges, ViewEncapsulation, inject } from '@angular/core';
import { TranslatePipe, TranslationService } from '../../i18n';
import { AppEvent } from '../../constants';
import { Extension, Repository, RunningEvent } from '../../models';

interface Banner {
  eventId: string;
  titleKey: string;
  name: string;
  version: string;
  user: string;
  ago: string;
  repository: string;
  progress: number;
  nodes: number;
  nodesDone: number;
}

/** Says above the list what is running, also if somebody else has started it */
@Component({
  selector: 'app-running-events',
  standalone: true,
  imports: [TranslatePipe],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  encapsulation: ViewEncapsulation.None,
  templateUrl: './running-events.component.html',
  styleUrl: './running-events.component.scss',
})
export class RunningEventsComponent implements OnChanges {
  @Input() events: RunningEvent[] = [];
  @Input() repositories: Repository[] = [];
  @Input() extensions: Extension[] = [];

  banners: Banner[] = [];

  private readonly time = new Intl.RelativeTimeFormat(inject(TranslationService).getLanguage(), { numeric: 'always' });

  ngOnChanges(): void {
    // The events of the extensions belong to the one for all extensions of their repository
    const whole = new Set(this.events.filter(({ extension }) => !extension).map(({ repository }) => repository));
    this.banners = this.events
      // A node that starts loads all extensions, and nobody has to wait for it
      .filter(({ startup, extension, repository }) => !startup && !(extension && whole.has(repository)))
      .map((event) => this.toBanner(event));
  }

  follow(eventId: string): void {
    document.dispatchEvent(new CustomEvent(AppEvent.EVENT_DETAILS_OPEN, { detail: { eventId } }));
  }

  private toBanner(event: RunningEvent): Banner {
    const repository = this.repositories.find(({ code }) => code === event.repository)?.name || event.repository;
    const extension = event.extension ? this.extensions.find(({ id, repoCode }) => id === event.extension && repoCode === event.repository) : undefined;
    const version = extension?.version?.available ?? '';
    const upgrade = event.type === 'INSTALL_EXTENSION' && !!extension?.installed && !!version;
    return {
      eventId: event.eventId,
      titleKey: upgrade ? 'running.upgrade' : `running.${event.type}`,
      name: event.extension ? extension?.name ?? event.extension : repository,
      version,
      user: event.user ?? '',
      ago: event.secondsSinceStart < 60 ? this.time.format(-event.secondsSinceStart, 'second') : this.time.format(-Math.floor(event.secondsSinceStart / 60), 'minute'),
      repository,
      progress: event.progress,
      nodes: event.nodes,
      nodesDone: event.nodesDone,
    };
  }
}
