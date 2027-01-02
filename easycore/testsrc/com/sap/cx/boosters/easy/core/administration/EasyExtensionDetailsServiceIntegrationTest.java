/*
 * Copyright (c) 2027 SAP SE or an SAP affiliate company. All rights reserved.
 */
package com.sap.cx.boosters.easy.core.administration;

import com.sap.cx.boosters.easy.core.data.EasyExtensionDetailsData;
import com.sap.cx.boosters.easy.core.data.EasyRequirementData;
import com.sap.cx.boosters.easy.core.enums.EasyEventStatusType;
import com.sap.cx.boosters.easy.core.enums.EasyEventTypeEnum;
import com.sap.cx.boosters.easy.core.enums.EasyExtensionTaskType;
import com.sap.cx.boosters.easy.core.enums.ExtensionDependencyType;
import com.sap.cx.boosters.easy.core.enums.ExtensionVersionType;
import com.sap.cx.boosters.easy.core.model.EasyEventModel;
import com.sap.cx.boosters.easy.core.model.EasyExtensionModel;
import com.sap.cx.boosters.easy.core.model.EasyExtensionTaskModel;
import com.sap.cx.boosters.easy.core.model.EasyLocalEventModel;
import com.sap.cx.boosters.easy.core.model.EasyRepositoryModel;
import com.sap.cx.boosters.easy.core.repository.service.EasyRepositoryService;
import de.hybris.bootstrap.annotations.IntegrationTest;
import de.hybris.platform.core.model.ItemModel;
import de.hybris.platform.servicelayer.ServicelayerJUnit5BaseTest;
import de.hybris.platform.servicelayer.exceptions.UnknownIdentifierException;
import de.hybris.platform.servicelayer.impex.ImportService;
import de.hybris.platform.servicelayer.impex.impl.ClasspathImpExResource;
import de.hybris.platform.servicelayer.model.ModelService;
import de.hybris.platform.servicelayer.user.UserService;
import jakarta.annotation.Resource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The page of an extension shows what it requires, who requires it and its last event.
 */
@IntegrationTest
class EasyExtensionDetailsServiceIntegrationTest extends ServicelayerJUnit5BaseTest {

    private static final String IMPEX_SETUP = "/easycore/test/extension/service/easyextensionservice-integration-test.impex";
    private static final String IMPEX_CLEANUP = "/easycore/test/extension/service/easyextensionservice-integration-test-cleanup.impex";
    private static final String REPOSITORY = "it-ext-svc-repo";

    @Resource
    private EasyExtensionDetailsService easyExtensionDetailsService;

    @Resource
    private EasyRepositoryService easyRepositoryService;

    @Resource
    private ModelService modelService;

    @Resource
    private ImportService importService;

    @Resource
    private UserService userService;

    private final List<ItemModel> created = new ArrayList<>();

    private EasyRepositoryModel repository;

    private int number;

    @BeforeEach
    void setUp() {
        importService.importData(new ClasspathImpExResource(IMPEX_SETUP, "utf-8"));
        repository = easyRepositoryService.getRepositoryByCode(REPOSITORY);
    }

    @AfterEach
    void tearDown() {
        modelService.detachAll();
        for (final ItemModel item : created.reversed()) {
            modelService.remove(item.getPk());
        }
        importService.importData(new ClasspathImpExResource(IMPEX_CLEANUP, "utf-8"));
    }

    @Test
    void allKindsOfRequirementsAreListedWithWhatIsMissingFirst() {
        this.extension("it-base", true, Set.of(), Set.of());
        // Its name comes last, but it has to be installed first
        this.extension("it-z-first", false, Set.of(), Set.of());
        this.extension("it-a-second", false, Set.of("it-group:it-z-first"), Set.of());
        this.extension("it-page", false, Set.of("it-group:it-base", "it-group:it-a-second", "it-group:it-z-first", "other:it-base", "it-nowhere"), Set.of("core", "it-not-deployed"));

        final List<String> requirements = this.details("it-page").getRequirements().stream().map(EasyExtensionDetailsServiceIntegrationTest::describe).toList();

        assertEquals(List.of(
                "EASY it-z-first NOT_INSTALLED it-ext-svc-repo null",
                "EASY it-a-second NOT_INSTALLED it-ext-svc-repo null",
                "COMMERCE it-not-deployed NOT_DEPLOYED null null",
                "EASY it-nowhere UNKNOWN null null",
                "EASY other:it-base UNKNOWN null null",
                "EASY it-base DONE it-ext-svc-repo 1.0.0",
                "FRAMEWORK 2612 DONE null null",
                "COMMERCE core DONE null null"), requirements);
    }

    @Test
    void anExtensionThatIsGoneFromItsRepositoryCannotBeInstalled() {
        final EasyExtensionModel gone = this.extension("it-gone", false, Set.of(), Set.of());
        gone.setOrphaned(true);
        modelService.save(gone);
        this.extension("it-page", false, Set.of("it-gone"), Set.of());

        assertEquals("UNKNOWN", this.details("it-page").getRequirements().getFirst().getState());
    }

    @Test
    void onlyInstalledExtensionsRequireIt() {
        this.extension("it-page", true, Set.of(), Set.of());
        this.extension("it-user", true, Set.of("it-group:it-page"), Set.of());
        this.extension("it-not-installed", false, Set.of("it-group:it-page"), Set.of());

        assertEquals(List.of("EASY it-user DONE it-ext-svc-repo 1.0.0"),
                this.details("it-page").getRequiredBy().stream().map(EasyExtensionDetailsServiceIntegrationTest::describe).toList());
    }

    @Test
    void theInstallationOfTheInstalledVersionIsFoundBehindLaterEvents() {
        final EasyExtensionModel extension = this.extension("it-page", true, Set.of(), Set.of());
        final Date installed = new Date(1_000_000_000L);
        this.event(extension, EasyEventTypeEnum.INSTALL_EXTENSION, "1.0.0", installed, EasyEventStatusType.SUCCESS);
        this.event(extension, EasyEventTypeEnum.REINSTALL_EXTENSION, "1.0.0", new Date(2_000_000_000L), EasyEventStatusType.SUCCESS);
        final EasyEventModel failed = this.event(extension, EasyEventTypeEnum.INSTALL_EXTENSION, "2.0.0", new Date(3_000_000_000L), EasyEventStatusType.FAILED);

        final EasyExtensionDetailsData details = this.details("it-page");

        assertEquals(installed, details.getInstalledAt());
        assertEquals(userService.getCurrentUser().getUid(), details.getInstalledBy());
        assertEquals(failed.getCode(), details.getLastEvent().getEventId());
        assertEquals("2.0.0", details.getLastEvent().getVersion());
        assertEquals("FAILED", details.getExtension().getLastEventStatus());
        assertEquals("FAILED", details.getLastEvent().getNodes().getFirst().getStatus());
        assertEquals("no bean", details.getLastEvent().getNodes().getFirst().getMessage());
        assertEquals(1, details.getLastEvent().getNodes().getFirst().getStep());
    }

    @Test
    void anExtensionWithoutEventsHasNone() {
        this.extension("it-page", false, Set.of(), Set.of());

        final EasyExtensionDetailsData details = this.details("it-page");

        assertNull(details.getLastEvent());
        assertNull(details.getInstalledAt());
        assertTrue(details.getRequiredBy().isEmpty());
    }

    @Test
    void anUnknownExtensionIsNotFound() {
        assertThrows(UnknownIdentifierException.class, () -> this.details("it-unknown"));
    }

    private EasyExtensionDetailsData details(final String id) {
        modelService.detachAll();
        return easyExtensionDetailsService.getDetails(REPOSITORY, id);
    }

    private static String describe(final EasyRequirementData data) {
        return data.getKind() + " " + data.getId() + " " + data.getState() + " " + data.getRepository() + " " + data.getVersion();
    }

    private EasyExtensionModel extension(final String id, final boolean installed, final Set<String> easy, final Set<String> commerce) {
        final EasyExtensionModel extension = modelService.create(EasyExtensionModel.class);
        extension.setGroupId("it-group");
        extension.setId(id);
        extension.setName(id);
        extension.setRepository(repository);
        extension.setPath("/" + id);
        extension.setInstalled(installed);
        extension.setVersion(Map.of(ExtensionVersionType.AVAILABLE, "1.0.0", ExtensionVersionType.INSTALLED, "1.0.0"));
        extension.setRevision(Map.of(ExtensionVersionType.AVAILABLE, "r1.0.0", ExtensionVersionType.INSTALLED, "r1.0.0"));
        extension.setEasyVersion(Map.of(ExtensionVersionType.AVAILABLE, "2612"));
        extension.setRequires(Map.of(ExtensionDependencyType.EASY, easy, ExtensionDependencyType.COMMERCE, commerce));
        return this.save(extension);
    }

    private EasyEventModel event(final EasyExtensionModel extension, final EasyEventTypeEnum type, final String version, final Date start, final EasyEventStatusType status) {
        final EasyEventModel event = modelService.create(EasyEventModel.class);
        event.setCode("it-details-" + number++);
        event.setType(type);
        event.setStart(start);
        event.setUser(userService.getCurrentUser());
        event.setRepository(repository);
        event.setExtension(extension);
        event.setExtensionVersion(version);
        event.setRepositoryRevision("r" + version);
        event.setClusterSizeOnEventCreation(1);
        this.save(event);
        final EasyLocalEventModel localEvent = modelService.create(EasyLocalEventModel.class);
        localEvent.setCode("it-details-" + number++);
        localEvent.setGlobalEvent(event);
        localEvent.setStart(start);
        localEvent.setNodeId("0");
        localEvent.setNodeType("local");
        this.save(localEvent);
        final EasyExtensionTaskModel task = modelService.create(EasyExtensionTaskModel.class);
        task.setType(EasyExtensionTaskType.LOADBEANS);
        task.setStatus(status);
        task.setLogs("[\"2027-01-02T10:00:00.000+0000 - [ERROR] - a.Exception: no bean\\n\\tat a.B.c(D.java:1)\\n \"]");
        task.setLocalEvent(localEvent);
        this.save(task);
        return event;
    }

    private <T extends ItemModel> T save(final T item) {
        modelService.save(item);
        created.add(item);
        return item;
    }
}
