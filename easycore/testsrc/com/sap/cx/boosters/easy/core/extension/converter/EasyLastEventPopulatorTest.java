/*
 * Copyright (c) 2027 SAP SE or an SAP affiliate company. All rights reserved.
 */
package com.sap.cx.boosters.easy.core.extension.converter;

import com.sap.cx.boosters.easy.core.data.EasyExtension;
import com.sap.cx.boosters.easy.core.enums.EasyEventStatusType;
import com.sap.cx.boosters.easy.core.enums.EasyEventTypeEnum;
import com.sap.cx.boosters.easy.core.event.service.EasyEventService;
import com.sap.cx.boosters.easy.core.event.service.EasyLastEvent;
import com.sap.cx.boosters.easy.core.model.EasyEventModel;
import de.hybris.bootstrap.annotations.UnitTest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import java.util.Date;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.*;

@UnitTest
class EasyLastEventPopulatorTest {

    private final EasyEventService easyEventService = mock(EasyEventService.class);

    @DisplayName("The last event tells the action, and its progress is only counted if a list shows it")
    @ParameterizedTest
    @EnumSource(EasyEventStatusType.class)
    void lastEvent(final EasyEventStatusType status) {
        final EasyEventModel event = mock(EasyEventModel.class);
        lenient().doReturn("event").when(event).getCode();
        lenient().doReturn(EasyEventTypeEnum.REINSTALL_EXTENSION).when(event).getType();
        lenient().doReturn(true).when(event).getStartup();
        lenient().doReturn(new Date(5)).when(event).getStart();
        lenient().doReturn(45).when(easyEventService).getCompletionProgress(event);
        final EasyLastEventPopulator populator = new EasyLastEventPopulator();
        populator.setEasyEventService(easyEventService);
        final EasyExtension extension = new EasyExtension();

        populator.populate(new EasyLastEvent(event, status), extension);

        assertEquals("event", extension.getLastEventId());
        assertEquals(status.getCode(), extension.getLastEventStatus());
        assertEquals("REINSTALL_EXTENSION", extension.getLastEventType());
        assertTrue(extension.isLastEventStartup());
        assertEquals(new Date(5), extension.getLastEventTime());
        verify(event, never()).getStatus();
        verify(easyEventService, times(status == EasyEventStatusType.RUNNING ? 1 : 0)).getCompletionProgress(event);
        assertEquals(status == EasyEventStatusType.SUCCESS ? 100 : status == EasyEventStatusType.RUNNING ? 45 : 0, extension.getProgressPercentage());
    }
}
