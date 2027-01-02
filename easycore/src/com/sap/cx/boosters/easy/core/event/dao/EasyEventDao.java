/*
 * Copyright (c) 2027 SAP SE or an SAP affiliate company. All rights reserved.
 */
package com.sap.cx.boosters.easy.core.event.dao;

import com.sap.cx.boosters.easy.core.enums.EasyEventStatusType;
import com.sap.cx.boosters.easy.core.enums.EasyEventTypeEnum;
import com.sap.cx.boosters.easy.core.model.EasyEventModel;
import com.sap.cx.boosters.easy.core.model.EasyExtensionModel;
import com.sap.cx.boosters.easy.core.model.EasyLocalEventModel;
import com.sap.cx.boosters.easy.core.model.EasyRepositoryModel;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * Finds events without loading the whole history of a repository.
 */
public interface EasyEventDao {

    /**
     * @param repository the repository
     * @return the last event of each extension that has one. Two if they have started in the same millisecond
     */
    List<EasyEventModel> findLatestExtensionEvents(EasyRepositoryModel repository);

    /**
     * @param events the events
     * @return their local events
     */
    List<EasyLocalEventModel> findLocalEvents(Collection<EasyEventModel> events);

    /**
     * @param events the events
     * @return the different statuses of the tasks of their local events. A local event without tasks is missing
     */
    Map<EasyLocalEventModel, Set<EasyEventStatusType>> findTaskStatuses(Collection<EasyEventModel> events);

    /**
     * @param repository the repository
     * @param type       the type, or null for each
     * @return the last event of the repository itself, not of its extensions
     */
    Optional<EasyEventModel> findLatestRepositoryEvent(EasyRepositoryModel repository, EasyEventTypeEnum type);

    /**
     * @return the last event of each extension of all repositories
     */
    List<EasyEventModel> findLatestExtensionEvents();

    /**
     * @return the last event of each repository itself, not of its extensions
     */
    List<EasyEventModel> findLatestRepositoryEvents();

    /**
     * @param extension the extension
     * @param type      the type, or null for each
     * @param count     the highest number of events
     * @return its events, the last one first
     */
    List<EasyEventModel> findExtensionEvents(EasyExtensionModel extension, EasyEventTypeEnum type, int count);

    /**
     * @param nodeId the id of a node of the cluster
     * @return the group under which the node has processed its last event
     */
    Optional<String> findNodeType(String nodeId);

    /**
     * @return the code of the event of any repository or extension that was started last
     */
    Optional<String> findLatestEventCode();

}
