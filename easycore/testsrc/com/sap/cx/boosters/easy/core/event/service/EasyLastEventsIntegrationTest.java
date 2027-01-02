/*
 * Copyright (c) 2027 SAP SE or an SAP affiliate company. All rights reserved.
 */
package com.sap.cx.boosters.easy.core.event.service;

import com.sap.cx.boosters.easy.core.data.EasyExtension;
import com.sap.cx.boosters.easy.core.enums.EasyEventStatusType;
import com.sap.cx.boosters.easy.core.enums.EasyEventTypeEnum;
import com.sap.cx.boosters.easy.core.enums.EasyExtensionTaskType;
import com.sap.cx.boosters.easy.core.enums.ExtensionVersionType;
import com.sap.cx.boosters.easy.core.event.data.EasyRunningEvent;
import com.sap.cx.boosters.easy.core.model.EasyEventModel;
import com.sap.cx.boosters.easy.core.model.EasyExtensionModel;
import com.sap.cx.boosters.easy.core.model.EasyExtensionTaskModel;
import com.sap.cx.boosters.easy.core.model.EasyLocalEventModel;
import com.sap.cx.boosters.easy.core.model.EasyRepositoryModel;
import com.sap.cx.boosters.easy.core.repository.service.EasyRepositoryService;
import de.hybris.bootstrap.annotations.IntegrationTest;
import de.hybris.platform.core.Registry;
import de.hybris.platform.core.model.ItemModel;
import de.hybris.platform.jdbcwrapper.JdbcTestSupport;
import de.hybris.platform.servicelayer.ServicelayerJUnit5BaseTest;
import de.hybris.platform.servicelayer.impex.ImportService;
import de.hybris.platform.servicelayer.impex.impl.ClasspathImpExResource;
import de.hybris.platform.servicelayer.model.ModelService;
import de.hybris.platform.servicelayer.user.UserService;
import jakarta.annotation.Resource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.function.Function;
import java.util.stream.Collectors;

import static com.sap.cx.boosters.easy.core.enums.EasyEventStatusType.FAILED;
import static com.sap.cx.boosters.easy.core.enums.EasyEventStatusType.RUNNING;
import static com.sap.cx.boosters.easy.core.enums.EasyEventStatusType.SUCCESS;
import static com.sap.cx.boosters.easy.core.enums.EasyEventStatusType.WARNING;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The list of extensions reads the last events with few searches, and must still show the same as the events themselves.
 */
@IntegrationTest
class EasyLastEventsIntegrationTest extends ServicelayerJUnit5BaseTest {

    private static final String IMPEX_SETUP = "/easycore/test/extension/service/easyextensionservice-integration-test.impex";
    private static final String IMPEX_CLEANUP = "/easycore/test/extension/service/easyextensionservice-integration-test-cleanup.impex";
    private static final String REPOSITORY = "it-ext-svc-repo";

    @Resource
    private EasyEventService easyEventService;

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
    void theListShowsTheStatusOfTheLastEvent() {
        final Date old = new Date(System.currentTimeMillis() - 100_000);
        final Date now = new Date();
        this.extension("never");
        this.event(this.extension("good"), old, 1, FAILED);
        this.event(this.find("good"), now, 1, SUCCESS);
        this.event(this.extension("failed"), old, 1, SUCCESS);
        this.event(this.find("failed"), now, 2, SUCCESS, FAILED);
        this.event(this.extension("warning"), now, 2, SUCCESS, WARNING);
        // Done only if all nodes are done
        this.event(this.extension("one-node"), now, 2, SUCCESS);
        this.event(this.extension("running"), now, 2, SUCCESS, RUNNING);
        this.event(this.extension("waiting"), now, 1);
        // An old event that nobody has ended
        this.event(this.extension("recovered"), old, 1);
        this.event(this.find("recovered"), now, 1, SUCCESS);
        final EasyEventModel refused = this.event(this.extension("refused"), now, 1);
        final EasyLocalEventModel local = this.localEvent(refused);
        local.setLogs("{\"VALIDATION\": {\"status\": \"FAILED\"}}");
        modelService.save(local);
        modelService.detachAll();

        final Map<String, EasyExtension> extensions = this.readList();
        final Map<String, String> statuses = new TreeMap<>();
        extensions.forEach((id, extension) -> statuses.put(id, String.valueOf(extension.getLastEventStatus())));

        assertEquals("{failed=FAILED, good=SUCCESS, it-demo=null, never=null, one-node=RUNNING, recovered=SUCCESS, refused=FAILED, running=RUNNING, waiting=RUNNING, warning=WARNING}", statuses.toString());
        extensions.forEach((id, extension) -> {
            final EasyEventModel event = easyEventService.getLatestEvent(REPOSITORY, id);
            assertEquals(null == event ? null : event.getStatus().getCode(), extension.getLastEventStatus(), "the event itself has the same status: " + id);
            assertEquals(null == event ? null : event.getCode(), extension.getLastEventId(), id);
        });
        assertEquals(List.of("one-node", "running", "waiting"), easyEventService.getRunningEvents().getEvents().stream()
                .filter(event -> REPOSITORY.equals(event.getRepository())).map(EasyRunningEvent::getExtension).sorted().toList());
    }

    @Test
    void theNumberOfSearchesDoesNotDependOnTheNumberOfExtensions() {
        this.extensionsWithEvents("a", 2, 2);
        final List<String> few = this.searches();
        this.extensionsWithEvents("b", 20, 5);
        final List<String> many = this.searches();

        assertFalse(few.isEmpty());
        // The rows of extensions, events and local events are loaded with one search for each type. The short list can still have them in the cache
        assertTrue(many.size() <= few.size() + 3, () -> "searches for 2 extensions:\n" + String.join("\n", few) + "\nfor 22:\n" + String.join("\n", many));
    }

    private List<String> searches() {
        modelService.detachAll();
        Registry.getCurrentTenant().getCache().clear();
        final JdbcTestSupport.JdbcStatistics statistics = JdbcTestSupport.createNewJdbcStatistics();
        statistics.attachToCurrentThread();
        try {
            this.readList();
            // The platform loads its types at any time, which are not part of the list
            return statistics.getRegisteredToCurrentThreadStatements().stream().map(String::valueOf).filter(statement -> statement.toLowerCase(Locale.ROOT).matches("(?s).*from\\s+\\w*easy(event|localevent|extension|repositor)\\w*.*")).toList();
        } finally {
            statistics.detach();
        }
    }

    private Map<String, EasyExtension> readList() {
        return easyRepositoryService.getRepositories().stream().filter(data -> REPOSITORY.equals(data.getCode())).findFirst().orElseThrow()
                .getExtensions().stream().collect(Collectors.toMap(EasyExtension::getId, Function.identity()));
    }

    private void extensionsWithEvents(final String prefix, final int extensions, final int events) {
        for (int i = 0; i < extensions; i++) {
            final EasyExtensionModel extension = this.extension(prefix + i);
            for (int j = 0; j < events; j++) {
                this.event(extension, new Date(1_000_000L * (j + 1)), 2, i % 2 == 0 ? SUCCESS : FAILED, SUCCESS);
            }
        }
    }

    private EasyExtensionModel find(final String id) {
        return created.stream().filter(EasyExtensionModel.class::isInstance).map(EasyExtensionModel.class::cast).filter(extension -> id.equals(extension.getId())).findFirst().orElseThrow();
    }

    private EasyExtensionModel extension(final String id) {
        final EasyExtensionModel extension = modelService.create(EasyExtensionModel.class);
        extension.setId(id);
        extension.setName(id);
        extension.setRepository(repository);
        extension.setPath("/" + id);
        extension.setInstalled(true);
        extension.setVersion(Map.of(ExtensionVersionType.AVAILABLE, "1", ExtensionVersionType.INSTALLED, "1"));
        extension.setEasyVersion(Map.of(ExtensionVersionType.AVAILABLE, "1", ExtensionVersionType.INSTALLED, "1"));
        return this.save(extension);
    }

    private EasyEventModel event(final EasyExtensionModel extension, final Date start, final int clusterSize, final EasyEventStatusType... localStatuses) {
        final EasyEventModel event = modelService.create(EasyEventModel.class);
        event.setCode("it-last-event-" + number++);
        event.setType(EasyEventTypeEnum.INSTALL_EXTENSION);
        event.setStart(start);
        event.setUser(userService.getCurrentUser());
        event.setRepository(repository);
        event.setExtension(extension);
        event.setClusterSizeOnEventCreation(clusterSize);
        this.save(event);
        Arrays.stream(localStatuses).forEach(status -> {
            final EasyLocalEventModel localEvent = this.localEvent(event);
            this.task(localEvent, EasyExtensionTaskType.values()[0], SUCCESS);
            this.task(localEvent, EasyExtensionTaskType.values()[1], status);
        });
        return event;
    }

    private EasyLocalEventModel localEvent(final EasyEventModel event) {
        final EasyLocalEventModel localEvent = modelService.create(EasyLocalEventModel.class);
        localEvent.setCode("it-last-event-" + number++);
        localEvent.setGlobalEvent(event);
        localEvent.setStart(event.getStart());
        return this.save(localEvent);
    }

    private void task(final EasyLocalEventModel localEvent, final EasyExtensionTaskType type, final EasyEventStatusType status) {
        final EasyExtensionTaskModel task = modelService.create(EasyExtensionTaskModel.class);
        task.setType(type);
        task.setStatus(status);
        task.setLocalEvent(localEvent);
        this.save(task);
    }

    private <T extends ItemModel> T save(final T item) {
        modelService.save(item);
        created.add(item);
        return item;
    }
}
