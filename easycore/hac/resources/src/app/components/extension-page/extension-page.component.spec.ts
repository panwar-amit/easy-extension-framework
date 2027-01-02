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
import { EasyExtensionService, PageAddressService, RepositoryService } from '../../services';
import { ExtensionStoreService } from '../../stores';
import { createMockExtension } from '../../../test-utils';
import { ExtensionPageComponent } from './extension-page.component';

describe('ExtensionPageComponent', () => {
  let fixture: ComponentFixture<ExtensionPageComponent>;
  let answers: { id: string; answer: (name: string) => void; fail: (error: Error) => void }[];
  let getReleases: vi.Mock;

  const details = (id: string, name: string, more = {}) => ({ extension: createMockExtension({ id, name, ...more }), requirements: [], requiredBy: [], lastEvent: null });
  const title = () => fixture.nativeElement.querySelector('h1')?.textContent.trim();
  const show = (id: string) => {
    fixture.componentRef.setInput('shown', { repository: 'shop', id });
    fixture.detectChanges();
  };
  const asked = (count: number) => vi.waitFor(() => expect(answers).toHaveLength(count));

  beforeEach(() => {
    window.history.replaceState(null, '', '/easyhac/extensions/');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    answers = [];
    getReleases = vi.fn().mockResolvedValue(['v2', 'v1']);
    const getDetails = (_: string, id: string) =>
      new Promise((resolve, reject) => answers.push({ id, answer: (name) => resolve(details(id, name, { system: id === 'cms' })), fail: reject }));
    TestBed.configureTestingModule({
      imports: [ExtensionPageComponent],
      providers: [{ provide: EasyExtensionService, useValue: { getDetails } }, { provide: RepositoryService, useValue: { getReleases } }],
    });
    fixture = TestBed.createComponent(ExtensionPageComponent);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('ignores the late answer for the extension before', async () => {
    show('points');
    await asked(1);
    show('mails');
    await asked(2);
    answers[1].answer('Mails');
    await vi.waitFor(() => expect(title()).toBe('Mails'));
    answers[0].answer('Points');
    await new Promise((resolve) => setTimeout(resolve));
    expect(title()).toBe('Mails');
  });

  it('reads it once more if something has changed while it was being read', async () => {
    const store = TestBed.inject(ExtensionStoreService);
    show('points');
    await asked(1);
    store.setExtensions([createMockExtension({ id: 'points' })], 'shop');
    store.setExtensions([createMockExtension({ id: 'points' })], 'shop');
    answers[0].answer('Before');
    await asked(2);
    answers[1].answer('After');
    await vi.waitFor(() => expect(title()).toBe('After'));
    expect(answers).toHaveLength(2);
  });

  it('keeps what it shows if a later answer fails, and says so', async () => {
    show('points');
    await asked(1);
    answers[0].answer('Points');
    await vi.waitFor(() => expect(title()).toBe('Points'));
    TestBed.inject(ExtensionStoreService).setExtensions([], 'shop');
    await asked(2);
    answers[1].fail(new Error('no connection'));
    await vi.waitFor(() => expect(fixture.nativeElement.querySelector('[role=alert]')?.textContent).toContain('no connection'));
    expect(title()).toBe('Points');
  });

  it('gives the focus to the name only after a link of the page', async () => {
    document.body.append(fixture.nativeElement);
    show('points');
    await asked(1);
    answers[0].answer('Points');
    await vi.waitFor(() => expect(title()).toBe('Points'));
    expect(document.activeElement).toBe(document.body);
    TestBed.inject(PageAddressService).change({ extension: { repository: 'shop', id: 'mails' } });
    show('mails');
    await asked(2);
    answers[1].answer('Mails');
    await vi.waitFor(() => expect(document.activeElement?.textContent?.trim()).toBe('Mails'));
  });

  it('asks for the releases only of a system repository, and once', async () => {
    show('points');
    await asked(1);
    answers[0].answer('Points');
    await vi.waitFor(() => expect(title()).toBe('Points'));
    expect(getReleases).not.toHaveBeenCalled();
    show('cms');
    await asked(2);
    answers[1].answer('CMS');
    await vi.waitFor(() => expect(fixture.nativeElement.querySelectorAll('#ext-release option')).toHaveLength(2));
    TestBed.inject(ExtensionStoreService).setExtensions([], 'shop');
    await asked(3);
    answers[2].answer('CMS');
    await fixture.whenStable();
    expect(getReleases).toHaveBeenCalledTimes(1);
  });
});
