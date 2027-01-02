/*
 * Copyright (c) 2027 SAP SE or an SAP affiliate company. All rights reserved.
 */
package com.sap.cx.boosters.easy.core.administration.impl;

import com.sap.cx.boosters.easy.core.data.EasyExtension;
import com.sap.cx.boosters.easy.core.data.EasyExtensionNodeData;
import com.sap.cx.boosters.easy.core.data.EasyLastEventData;
import com.sap.cx.boosters.easy.core.enums.EasyEventStatusType;
import com.sap.cx.boosters.easy.core.enums.EasyEventTypeEnum;
import com.sap.cx.boosters.easy.core.enums.EasyExtensionTaskType;
import com.sap.cx.boosters.easy.core.event.dao.EasyEventDao;
import com.sap.cx.boosters.easy.core.event.log.EasyEventLogData;
import com.sap.cx.boosters.easy.core.event.log.EasyLocalEventLogData;
import com.sap.cx.boosters.easy.core.event.log.EasyTaskLogData;
import com.sap.cx.boosters.easy.core.event.validation.EasyExtensionPrerequisitesChecker;
import com.sap.cx.boosters.easy.core.extension.EasyExtensionService;
import com.sap.cx.boosters.easy.core.model.EasyEventModel;
import com.sap.cx.boosters.easy.core.model.EasyExtensionModel;
import com.sap.cx.boosters.easy.core.model.EasyExtensionTaskModel;
import com.sap.cx.boosters.easy.core.model.EasyLocalEventModel;
import de.hybris.bootstrap.annotations.UnitTest;
import de.hybris.platform.servicelayer.dto.converter.Converter;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.util.Arrays;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static com.sap.cx.boosters.easy.core.enums.EasyEventStatusType.CREATED;
import static com.sap.cx.boosters.easy.core.enums.EasyEventStatusType.FAILED;
import static com.sap.cx.boosters.easy.core.enums.EasyEventStatusType.RUNNING;
import static com.sap.cx.boosters.easy.core.enums.EasyEventStatusType.SUCCESS;
import static com.sap.cx.boosters.easy.core.enums.EasyEventStatusType.WARNING;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** The page must only say about a node what its last event has really done there. */
@UnitTest
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class DefaultEasyExtensionDetailsServiceTest {

    private static final EasyExtensionTaskType COPY = EasyExtensionTaskType.EXTENSIONCOPY;
    private static final EasyExtensionTaskType BEANS = EasyExtensionTaskType.LOADBEANS;

    @Mock
    private EasyExtensionService easyExtensionService;

    @Mock
    private EasyExtensionPrerequisitesChecker easyExtensionPrerequisitesChecker;

    @Mock
    private EasyEventDao easyEventDao;

    @Mock
    private Converter<EasyExtensionModel, EasyExtension> extensionConverter;

    @Mock
    private Converter<EasyEventModel, EasyEventLogData> logConverter;

    @Mock
    private EasyExtensionModel extension;

    @Mock
    private EasyEventModel event;

    private Set<String> nodes = Set.of("0", "1", "2");

    private DefaultEasyExtensionDetailsService service;

    @BeforeEach
    void setUp() {
        service = new DefaultEasyExtensionDetailsService() {
            @Override
            protected Set<String> getNodeIds() {
                return nodes;
            }
        };
        service.setEasyExtensionService(easyExtensionService);
        service.setEasyExtensionPrerequisitesChecker(easyExtensionPrerequisitesChecker);
        service.setEasyEventDao(easyEventDao);
        service.setEasyExtensionModelToDomainConverter(extensionConverter);
        service.setEasyLastEventPopulator((lastEvent, data) -> data.setLastEventStatus(lastEvent.status().getCode()));
        service.setEventLogDataConverter(logConverter);
        when(easyExtensionService.getExtensionForRepositoryCodeAndExtensionId("repository", "id")).thenReturn(extension);
        when(extensionConverter.convert(extension)).thenReturn(new EasyExtension());
        when(easyEventDao.findExtensionEvents(any(), isNull(), anyInt())).thenReturn(List.of(event));
        when(easyEventDao.findNodeType(any())).thenReturn(Optional.empty());
        when(easyEventDao.findNodeType("1")).thenReturn(Optional.of("storefront"));
        when(event.getType()).thenReturn(EasyEventTypeEnum.INSTALL_EXTENSION);
    }

    @Test
    void nodesThatNeverGotTheEventHaveNotFailed() {
        this.ended(FAILED, this.node("0", FAILED, this.task(COPY, SUCCESS), this.task(BEANS, FAILED, "2027-01-02T10:00:00.000+0000 - [INFO] - Loading",
                "2027-01-02T10:00:01.000+0000 - [ERROR] - java.lang.RuntimeException: Failed\n\tat a.B.c(D.java:1)\nCaused by: java.lang.IllegalStateException: no bean 'x'\n\tat a.B.c(D.java:2)\n\t... 3 more\n ")));

        final EasyLastEventData data = service.getDetails("repository", "id").getLastEvent();

        assertEquals("[integration-0=FAILED, storefront-1=NOT_STARTED, node-2=NOT_STARTED]", names(data));
        final EasyExtensionNodeData failed = data.getNodes().getFirst();
        assertEquals("LOADBEANS", failed.getTask());
        assertEquals(2, failed.getStep());
        assertEquals(2, failed.getSteps());
        assertEquals("no bean 'x'", failed.getMessage());
        assertFalse(data.isTypesTakenBack());
    }

    @Test
    void nodesWaitWhileTheEventIsRunning() {
        this.ended(RUNNING, this.node("0", RUNNING));

        assertEquals("[integration-0=RUNNING, storefront-1=WAITING, node-2=WAITING]", names(service.getDetails("repository", "id").getLastEvent()));
    }

    @Test
    void aNodeThatHasLeftTheClusterIsMarked() {
        this.ended(SUCCESS, this.node("0", SUCCESS), this.node("1", SUCCESS), this.node("7", SUCCESS), this.node("2", SUCCESS));

        final EasyLastEventData data = service.getDetails("repository", "id").getLastEvent();

        assertEquals(List.of("7"), data.getNodes().stream().filter(EasyExtensionNodeData::isLeft).map(EasyExtensionNodeData::getId).toList());
    }

    @Test
    void withoutAClusterNobodyHasLeft() {
        nodes = Set.of();
        this.ended(SUCCESS, this.node("0", SUCCESS));

        final EasyLastEventData data = service.getDetails("repository", "id").getLastEvent();

        assertEquals("[integration-0=SUCCESS]", names(data));
        assertFalse(data.getNodes().getFirst().isLeft());
    }

    @Test
    void onlyTheNodeThatStartsGetsItsEvent() {
        when(event.getStartup()).thenReturn(true);
        this.ended(SUCCESS, this.node("1", SUCCESS));

        assertEquals("[integration-1=SUCCESS]", names(service.getDetails("repository", "id").getLastEvent()));
    }

    @Test
    void aRefusedEventHasNoStep() {
        // No task exists, and only the log of the node has the reason
        final EasyLocalEventModel node = this.node("0", CREATED);
        this.ended(FAILED, node);
        this.logs(Map.of(node, Map.of(EasyExtensionTaskType.VALIDATION, log(FAILED, "2027-01-02T10:00:01.000+0000 - [ERROR] - jakarta.validation.ValidationException: It requires 'x'\n\tat a.B.c(D.java:1)\n "))));

        final EasyExtensionNodeData failed = service.getDetails("repository", "id").getLastEvent().getNodes().getFirst();

        assertEquals("FAILED", failed.getStatus());
        assertEquals("It requires 'x'", failed.getMessage());
        assertNull(failed.getStep());
    }

    @Test
    void aWarningIsExplainedToo() {
        this.ended(WARNING, this.node("0", WARNING, this.task(COPY, WARNING, "2027-01-02T10:00:01.000+0000 - [WARN] - Line 3 is wrong ")));

        final EasyExtensionNodeData node = service.getDetails("repository", "id").getLastEvent().getNodes().getFirst();

        assertEquals("WARNING", node.getStatus());
        assertEquals("Line 3 is wrong", node.getMessage());
    }

    @Test
    void theStatusIsReadOnceForAllParts() {
        when(event.getStatus()).thenReturn(RUNNING, SUCCESS);
        when(event.getLocalEvents()).thenReturn(List.of());

        final var details = service.getDetails("repository", "id");

        assertEquals("RUNNING", details.getLastEvent().getStatus());
        assertEquals("RUNNING", details.getExtension().getLastEventStatus());
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "java.lang.IllegalStateException: no bean|no bean",
            "java.lang.NullPointerException|java.lang.NullPointerException",
            "org.a.Outer$Inner: text: more|text: more",
            "A plain text: with a colon|A plain text: with a colon",
            "com.acme.Service is missing|com.acme.Service is missing",
    })
    void theReasonHasNoNameOfTheException(final String text, final String reason) {
        assertEquals(reason, DefaultEasyExtensionDetailsService.getReason(text));
    }

    @Test
    void aReasonCanHaveSomeLinesAndIsNotEndless() {
        assertEquals("first\nsecond", DefaultEasyExtensionDetailsService.getReason("a.B: first\nsecond\n\tat a.B.c(D.java:1)"));
        assertTrue(DefaultEasyExtensionDetailsService.getReason("x".repeat(5000)).length() <= 1000);
    }

    private static String names(final EasyLastEventData data) {
        return data.getNodes().stream().map(node -> node.getName() + "=" + node.getStatus()).toList().toString();
    }

    private void ended(final EasyEventStatusType status, final EasyLocalEventModel... localEvents) {
        when(event.getStatus()).thenReturn(status);
        when(event.getLocalEvents()).thenReturn(Arrays.asList(localEvents));
        final Map<EasyLocalEventModel, Map<EasyExtensionTaskType, EasyTaskLogData>> logs = new LinkedHashMap<>();
        for (final EasyLocalEventModel localEvent : localEvents) {
            final Map<EasyExtensionTaskType, EasyTaskLogData> tasks = new LinkedHashMap<>();
            localEvent.getTasks().forEach(task -> tasks.put(task.getType(), log(task.getStatus(), task.getLogs())));
            logs.put(localEvent, tasks);
        }
        this.logs(logs);
    }

    private void logs(final Map<EasyLocalEventModel, Map<EasyExtensionTaskType, EasyTaskLogData>> logs) {
        final EasyEventLogData data = new EasyEventLogData();
        data.setClusterLogData(Map.of("integration", logs.entrySet().stream().map(entry -> {
            final EasyLocalEventLogData node = new EasyLocalEventLogData();
            node.setLocalEventId(entry.getKey().getCode());
            node.setLogs(entry.getValue());
            return node;
        }).toList()));
        when(logConverter.convert(event)).thenReturn(data);
    }

    private static EasyTaskLogData log(final EasyEventStatusType status, final String logs) {
        final EasyTaskLogData data = new EasyTaskLogData();
        data.setStatus(status.getCode());
        data.setLogs(null == logs ? List.of() : Arrays.asList(logs.split("\\|")));
        return data;
    }

    private EasyLocalEventModel node(final String id, final EasyEventStatusType status, final EasyExtensionTaskModel... tasks) {
        final EasyLocalEventModel node = mock(EasyLocalEventModel.class);
        when(node.getCode()).thenReturn("event-" + id);
        when(node.getNodeId()).thenReturn(id);
        when(node.getNodeType()).thenReturn("integration");
        when(node.getStart()).thenReturn(new Date(Long.parseLong(id)));
        when(node.getStatus()).thenReturn(status);
        when(node.getTasks()).thenReturn(Arrays.asList(tasks));
        return node;
    }

    private EasyExtensionTaskModel task(final EasyExtensionTaskType type, final EasyEventStatusType status, final String... logs) {
        final EasyExtensionTaskModel task = mock(EasyExtensionTaskModel.class);
        when(task.getType()).thenReturn(type);
        when(task.getStatus()).thenReturn(status);
        when(task.getLogs()).thenReturn(logs.length == 0 ? null : String.join("|", logs));
        return task;
    }
}
