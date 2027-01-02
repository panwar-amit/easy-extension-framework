/*
 * Copyright (c) 2027 SAP SE or an SAP affiliate company. All rights reserved.
 */
package com.sap.cx.boosters.easy.core.extension.converter;

import com.sap.cx.boosters.easy.core.data.EasyExtension;
import com.sap.cx.boosters.easy.core.enums.EasyEventStatusType;
import com.sap.cx.boosters.easy.core.event.service.EasyEventService;
import com.sap.cx.boosters.easy.core.event.service.EasyLastEvent;
import com.sap.cx.boosters.easy.core.model.EasyEventModel;
import de.hybris.platform.converters.Populator;
import org.apache.commons.lang3.BooleanUtils;

/**
 * Tells what the last action of an extension was, and how far it is.
 */
public class EasyLastEventPopulator implements Populator<EasyLastEvent, EasyExtension> {

    private EasyEventService easyEventService;

    @Override
    public void populate(final EasyLastEvent lastEvent, final EasyExtension extension) {
        final EasyEventModel event = lastEvent.event();
        extension.setLastEventStatus(lastEvent.status().getCode());
        extension.setLastEventId(event.getCode());
        extension.setLastEventTime(event.getStart());
        extension.setLastEventStartup(BooleanUtils.isTrue(event.getStartup()));
        if (null != event.getType()) {
            extension.setLastEventType(event.getType().getCode());
        }
        // The progress of an event that has failed needs more searches, and a list does not show it
        if (lastEvent.status() == EasyEventStatusType.SUCCESS) {
            extension.setProgressPercentage(100);
        } else if (lastEvent.status() == EasyEventStatusType.RUNNING) {
            extension.setProgressPercentage(easyEventService.getCompletionProgress(event));
        }
    }

    public void setEasyEventService(final EasyEventService easyEventService) {
        this.easyEventService = easyEventService;
    }
}
