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

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { RepositoriesComponent } from './repositories.component';
import { EasyEventService, RepositoryService, EasyInstallerService } from '../../services';
import { clearMessages, messages$ } from '../../utils/notification.util';
import { ExtensionStoreService } from '../../stores';

describe('RepositoriesComponent', () => {
  let component: RepositoriesComponent;
  let fixture: ComponentFixture<RepositoriesComponent>;
  let mockRepoService: { getRepositories: vi.Mock };
  let mockInstallerService: { updateRepository: vi.Mock };
  let mockExtensionStore: { setExtensions: vi.Mock };

  beforeEach(async () => {
    mockRepoService = { getRepositories: vi.fn().mockResolvedValue([]) };
    mockInstallerService = { updateRepository: vi.fn().mockResolvedValue({ success: true }) };
    mockExtensionStore = {
      setExtensions: vi.fn(),
      extensions$: new BehaviorSubject([]),
      globalEventRunning$: new BehaviorSubject(false),
      get extensions() { return []; },
    };

    await TestBed.configureTestingModule({
      imports: [RepositoriesComponent],
      providers: [
        { provide: RepositoryService, useValue: mockRepoService },
        { provide: EasyInstallerService, useValue: mockInstallerService },
        { provide: ExtensionStoreService, useValue: mockExtensionStore },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(RepositoriesComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should call getRepositories on init', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    expect(mockRepoService.getRepositories).toHaveBeenCalled();
  });

  it('should show the "no repository" panel when the list is empty', async () => {
    mockRepoService.getRepositories.mockResolvedValue([]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Connect your first repository');
  });

  it('should populate repoList from the service response', async () => {
    mockRepoService.getRepositories.mockResolvedValue([
      { code: 'r1', name: 'Repo 1', validated: true },
      { code: 'r2', name: 'Repo 2', validated: false },
    ]);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(component.repoList).toHaveLength(2);
    expect(component.repoList[0].code).toBe('r1');
  });

  it('should handle getRepositories error gracefully', async () => {
    mockRepoService.getRepositories.mockRejectedValue(new Error('Network error'));
    await component.getRepositories();
    expect(component.repoList).toHaveLength(0);
  });

  it('should handle updateRepository error gracefully', async () => {
    mockInstallerService.updateRepository.mockRejectedValue(new Error('Update failed'));
    const repo = { code: 'r1', name: 'Repo 1', validated: true };
    await component.updateRepository(repo as any);
    expect(component.busy).toBe(false);
  });

  it('should sync extensions from repository payload into store', async () => {
    mockRepoService.getRepositories.mockResolvedValue([
      { code: 'r1', name: 'Repo 1', validated: true, extensions: [{ id: 'e1' }, { id: 'e2' }] },
      { code: 'r2', name: 'Repo 2', validated: true, extensions: [] },
    ]);

    await component.getRepositories();

    expect(mockExtensionStore.setExtensions).toHaveBeenCalledWith([{ id: 'e1' }, { id: 'e2' }], 'r1');
    expect(mockExtensionStore.setExtensions).toHaveBeenCalledWith([], 'r2');
  });

  describe('updateRepository', () => {
    const repo = { code: 'r1', name: 'Repo 1', validated: true };

    it('should call updateRepository service with the repo code', async () => {
      await component.updateRepository(repo);
      expect(mockInstallerService.updateRepository).toHaveBeenCalledWith(
        'r1', expect.any(String), expect.any(Headers)
      );
    });

    it('should set busy=false after update completes', async () => {
      await component.updateRepository(repo);
      expect(component.busy).toBe(false);
    });
  });

  describe('states', () => {
    const show = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };

    it('does not say that there is no repository before the server has answered', () => {
      mockRepoService.getRepositories.mockReturnValue(new Promise(() => {}));
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).not.toContain('Connect your first repository');
      expect(fixture.nativeElement.querySelector('.easy-state ui5-busy-indicator')).not.toBeNull();
    });

    it('says that the list could not be loaded, and loads it again on request', async () => {
      mockRepoService.getRepositories.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 500 }));
      const page = await show();
      expect(page.querySelector('[role=alert]')?.textContent).toContain('The extensions could not be loaded');
      expect(page.textContent).not.toContain('Connect your first repository');

      (page.querySelector('.easy-state-retry') as HTMLElement).click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(page.textContent).toContain('Connect your first repository');
    });

    it('keeps the list when it can not be refreshed, and says so', async () => {
      mockRepoService.getRepositories.mockResolvedValueOnce([{ code: 'r1', name: 'Repo 1', validated: true }]);
      const page = await show();
      mockRepoService.getRepositories.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      await component.getRepositories();
      expect(component.repoList).toHaveLength(1);
      expect(page.querySelector('.easy-outdated')?.textContent).toContain('It could not be refreshed. The server could not be reached.');
    });

    it('tells a user who may only look', async () => {
      mockRepoService.getRepositories.mockResolvedValue([{ code: 'r1', name: 'Repo 1', validated: true, readOnly: true }]);
      const page = await show();
      expect(page.querySelector('.easy-read-only')?.textContent).toContain('You can look, but not change anything');
    });

    it('reads the repositories again after a failed update, because they say that it has failed', async () => {
      mockInstallerService.updateRepository.mockRejectedValue(new Error('Update failed'));
      await component.updateRepository({ code: 'r1', name: 'Repo 1', validated: true } as any);
      expect(mockRepoService.getRepositories).toHaveBeenCalledTimes(1);
    });
  });

  describe('with the extensions', () => {
    const list = (...extensions: any[]) => [
      { code: 'r1', name: 'Repo 1', validated: true, extensions },
      { code: 'r2', name: 'Repo 2', validated: true, extensions: [] },
    ];
    const extension = (id: string, more = {}) => ({ id, name: `Name of ${id}`, installed: true, version: { installed: '1.0', available: '1.0' }, ...more });
    const events = { getEvent: vi.fn(), getRunningEvents: vi.fn(), getNodeStatusForExtension: vi.fn().mockResolvedValue([]) };
    let shown: string[] = [];

    beforeEach(() => {
      TestBed.resetTestingModule();
      window.history.replaceState(null, '', '/easyhac/extensions/');
      vi.spyOn(console, 'error').mockImplementation(() => {});
      clearMessages();
      messages$.subscribe((messages) => (shown = messages.map(({ kind, lines }) => `${kind}: ${lines.join(' | ')}`)));
      events.getEvent.mockReset().mockResolvedValue({ status: 'SUCCESS' });
      events.getRunningEvents.mockReset().mockResolvedValue({ latestEventId: 'e1', events: [] });
      TestBed.configureTestingModule({
        imports: [RepositoriesComponent],
        providers: [
          { provide: RepositoryService, useValue: mockRepoService },
          { provide: EasyInstallerService, useValue: mockInstallerService },
          { provide: EasyEventService, useValue: events },
        ],
      });
      fixture = TestBed.createComponent(RepositoriesComponent);
      component = fixture.componentInstance;
      fixture.componentRef.setInput('page', 'extensions');
    });
    afterEach(() => {
      fixture.destroy();
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    const open = async () => {
      fixture.detectChanges();
      await vi.waitFor(() => expect(component.loading).toBe(false));
      fixture.detectChanges();
    };

    it('fetches all repositories one after the other and names what is new', async () => {
      mockRepoService.getRepositories.mockResolvedValue(list(extension('points'), extension('old', { updateAvailable: true })));
      await open();
      let parallel = 0;
      mockInstallerService.updateRepository.mockImplementation(async () => {
        expect(++parallel).toBe(1);
        await Promise.resolve();
        parallel--;
        return { success: true, eventId: 'event-1' };
      });
      mockRepoService.getRepositories.mockResolvedValue(list(
        extension('points', { updateAvailable: true, version: { installed: '1.0', available: '1.1' } }), extension('old', { updateAvailable: true }), extension('gift', { installed: false })));
      await component.checkForUpdates();
      expect(mockInstallerService.updateRepository.mock.calls.map(([code]) => code)).toEqual(['r1', 'r2']);
      expect(shown).toEqual(['success: Updates: Name of points. New extensions: Name of gift.']);
      expect(component.checking).toBe(0);
    });

    it('says that nothing is new, and goes on after a repository that fails', async () => {
      mockRepoService.getRepositories.mockResolvedValue(list(extension('points')));
      await open();
      mockInstallerService.updateRepository.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 500, message: 'No access' })).mockResolvedValue({ success: true, eventId: 'event-2' });
      await component.checkForUpdates();
      expect(shown[0]).toBe('success: Nothing new.');
      expect(shown[1]).toMatch(/^error: Repo 1: /);

      clearMessages();
      events.getEvent.mockResolvedValue({ status: 'FAILED' });
      mockInstallerService.updateRepository.mockResolvedValue({ success: true, eventId: 'event-3' });
      await component.checkForUpdates();
      expect(shown).toEqual(['error: Repo 1: the update failed. EventId: event-3 | Repo 2: the update failed. EventId: event-3']);
    });

    it('reads the list again when somebody else has started something, and shows it', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      mockRepoService.getRepositories.mockResolvedValue(list(extension('points')));
      await open();
      expect(mockRepoService.getRepositories).toHaveBeenCalledTimes(1);
      events.getRunningEvents.mockResolvedValue({
        latestEventId: 'e2',
        events: [{ eventId: 'e2', type: 'REINSTALL_EXTENSION', repository: 'r1', extension: 'points', user: 'admin', secondsSinceStart: 2, progress: 10, nodes: 2, nodesDone: 0 }],
      });
      await vi.advanceTimersByTimeAsync(30_000);
      fixture.detectChanges();
      expect(mockRepoService.getRepositories).toHaveBeenCalledTimes(2);
      expect(fixture.nativeElement.querySelector('.easy-running')?.textContent).toContain('Name of points is being reloaded');
      expect(component.busyRepositories).toEqual(new Set(['r1']));
    });

    it('opens the earlier tab again when "back" comes right after the choice of a tab', async () => {
      window.history.replaceState(null, '', '/easyhac/repositories/?repository=r2');
      window.dispatchEvent(new PopStateEvent('popstate'));
      mockRepoService.getRepositories.mockResolvedValue(list(extension('points')));
      fixture.componentRef.setInput('page', 'repositories');
      await open();
      const tabs = [...fixture.nativeElement.querySelectorAll('ui5-tab')] as any[];
      expect(tabs.map(({ selected }) => selected)).toEqual([false, true]);

      component.openTab(new CustomEvent('tab-select', { detail: { tabIndex: 0 } }));
      // As the control does it after the event
      tabs.forEach((tab, index) => (tab.selected = index === 0));
      window.history.replaceState(null, '', '/easyhac/repositories/?repository=r2');
      window.dispatchEvent(new PopStateEvent('popstate'));
      fixture.detectChanges();
      expect(tabs.map(({ selected }) => selected)).toEqual([false, true]);
    });

    it('shows the other repositories if one can not be read', async () => {
      const [first, second] = list(extension('points'));
      mockRepoService.getRepositories.mockResolvedValue([first, { ...second, unreadable: true }]);
      await open();
      expect(fixture.nativeElement.querySelector('.easy-unreadable')?.textContent).toContain('Repo 2 could not be read. The other repositories are shown.');
      expect(fixture.nativeElement.querySelectorAll('.ext-row')).toHaveLength(1);
    });
  });
});
