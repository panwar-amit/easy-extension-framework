/*
 * Copyright (c) 2027 SAP SE or an SAP affiliate company. All rights reserved.
 */
package com.sap.cx.boosters.easy.core.event.service;

import com.sap.cx.boosters.easy.core.enums.EasyEventStatusType;
import com.sap.cx.boosters.easy.core.model.EasyEventModel;

/**
 * The last event of an extension.
 *
 * @param event  the event
 * @param status its status. It is calculated, and asking the event for it needs several searches
 */
public record EasyLastEvent(EasyEventModel event, EasyEventStatusType status) {
}
