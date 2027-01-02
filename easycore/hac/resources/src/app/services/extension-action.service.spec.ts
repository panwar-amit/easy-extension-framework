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

import { EventEmitter } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { mockExtensions } from '../../test-utils/fixtures';
import { ExtensionActionService } from './extension-action.service';
import { InstallerEventType } from './installer';

describe('ExtensionActionService', () => {
  let actions: ExtensionActionService;

  beforeEach(() => {
    actions = TestBed.inject(ExtensionActionService);
  });

  afterEach(() => TestBed.resetTestingModule());

  describe('install', () => {
    it('emits action when no configurationSchema', () => {
      const ext = mockExtensions.remoteNotInstalled();
      ext.configurationSchema = null;
      const emitter = new EventEmitter<CustomEvent>();
      const emitted: CustomEvent[] = [];
      emitter.subscribe(e => emitted.push(e));

      actions.install(ext, 'test-repo', emitter);

      expect(emitted).toHaveLength(1);
      expect(emitted[0].detail.eventType).toBe(InstallerEventType.INSTALL_EXTENSION);
    });

    it('dispatches wizard-open event when configurationSchema is set', () => {
      const ext = mockExtensions.withConfigSchema();
      const emitter = new EventEmitter<CustomEvent>();
      const spy = vi.spyOn(document, 'dispatchEvent');

      actions.install(ext, 'test-repo', emitter);

      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ type: 'easy-installwizard-open' }));
      spy.mockRestore();
    });
  });

  it('reload asks first', () => {
    const ext = mockExtensions.localInstalledUpToDate();
    const spy = vi.spyOn(document, 'dispatchEvent');

    actions.reload(ext, 'test-repo');

    const event = spy.mock.calls[0][0] as CustomEvent;
    expect(event.type).toBe('easy-extension-question-open');
    expect(event.detail).toEqual({ extension: ext, repoCode: 'test-repo', eventType: InstallerEventType.RELOAD_EXTENSION });
    spy.mockRestore();
  });

  it('uninstall asks first', () => {
    const ext = mockExtensions.localInstalledUpToDate();
    const spy = vi.spyOn(document, 'dispatchEvent');

    actions.uninstall(ext, 'test-repo');

    const event = spy.mock.calls[0][0] as CustomEvent;
    expect(event.type).toBe('easy-extension-question-open');
    expect(event.detail).toEqual({ extension: ext, repoCode: 'test-repo', eventType: InstallerEventType.UNINSTALL_EXTENSION });
    spy.mockRestore();
  });

  it('openEventDetails dispatches EVENT_DETAILS_OPEN', () => {
    const ext = mockExtensions.eventSuccess();
    const spy = vi.spyOn(document, 'dispatchEvent');

    actions.openEventDetails(ext, 'test-repo');

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'open-easy-event-details' })
    );
    spy.mockRestore();
  });
});
