/*
 * Copyright (c) 2027 SAP SE or an SAP affiliate company. All rights reserved.
 */
package com.sap.cx.boosters.easy.core.event.dao.impl;

import com.sap.cx.boosters.easy.core.enums.EasyEventStatusType;
import com.sap.cx.boosters.easy.core.enums.EasyEventTypeEnum;
import com.sap.cx.boosters.easy.core.event.dao.EasyEventDao;
import com.sap.cx.boosters.easy.core.helper.ExistingItemsSearch;
import com.sap.cx.boosters.easy.core.model.EasyEventModel;
import com.sap.cx.boosters.easy.core.model.EasyExtensionModel;
import com.sap.cx.boosters.easy.core.model.EasyLocalEventModel;
import com.sap.cx.boosters.easy.core.model.EasyRepositoryModel;
import de.hybris.platform.servicelayer.search.FlexibleSearchQuery;
import de.hybris.platform.servicelayer.search.FlexibleSearchService;

import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

/**
 * The default implementation of {@link EasyEventDao}
 */
public class DefaultEasyEventDao implements EasyEventDao {

    /** The database stops at the first newer event. With a MAX it reads all events of the extension for each of them */
    private static final String IS_LAST_OF_EXTENSION = "NOT EXISTS ({{SELECT {n.pk} FROM {EasyEvent AS n} WHERE {n.extension} = {e.extension} AND {n.start} > {e.start}}})";

    private static final String IS_LAST_OF_REPOSITORY = "NOT EXISTS ({{SELECT {n.pk} FROM {EasyEvent AS n} WHERE {n.repository} = {e.repository} AND {n.extension} IS NULL AND {n.start} > {e.start}}})";

    private static final String LATEST_OF_ALL_EXTENSIONS = "SELECT {e.pk} FROM {EasyEvent AS e} WHERE {e.extension} IS NOT NULL AND " + IS_LAST_OF_EXTENSION;

    private static final String LATEST_OF_EXTENSIONS = LATEST_OF_ALL_EXTENSIONS + " AND {e.repository} = ?repository";

    private static final String LATEST_OF_REPOSITORIES = "SELECT {e.pk} FROM {EasyEvent AS e} WHERE {e.extension} IS NULL AND " + IS_LAST_OF_REPOSITORY;

    private static final String LOCAL_EVENTS = "SELECT {pk} FROM {EasyLocalEvent} WHERE {globalEvent} IN (?events)";

    private static final String TASK_STATUSES = "SELECT {t.localEvent}, {t.status} FROM {EasyExtensionTask AS t JOIN EasyLocalEvent AS l ON {t.localEvent} = {l.pk}}"
            + " WHERE {l.globalEvent} IN (?events) GROUP BY {t.localEvent}, {t.status}";

    private static final String OF_REPOSITORY = "SELECT {pk} FROM {EasyEvent} WHERE {repository} = ?repository AND {extension} IS NULL";

    private static final String OF_EXTENSION = "SELECT {pk} FROM {EasyEvent} WHERE {extension} = ?extension";

    private static final String LAST_FIRST = " ORDER BY {start} DESC, {pk} DESC";

    private static final String NODE_TYPE = "SELECT {nodeType} FROM {EasyLocalEvent} WHERE {nodeId} = ?nodeId" + LAST_FIRST;

    private static final String CODE_BY_START = "SELECT {code} FROM {EasyEvent}" + LAST_FIRST;

    private FlexibleSearchService flexibleSearchService;

    private ExistingItemsSearch existingItemsSearch;

    @Override
    public List<EasyEventModel> findLatestExtensionEvents(final EasyRepositoryModel repository) {
        return this.search(LATEST_OF_EXTENSIONS, Map.of("repository", repository));
    }

    @Override
    public List<EasyLocalEventModel> findLocalEvents(final Collection<EasyEventModel> events) {
        return events.isEmpty() ? List.of() : this.search(LOCAL_EVENTS, Map.of("events", events));
    }

    @Override
    public Map<EasyLocalEventModel, Set<EasyEventStatusType>> findTaskStatuses(final Collection<EasyEventModel> events) {
        if (events.isEmpty()) {
            return Map.of();
        }
        final FlexibleSearchQuery query = new FlexibleSearchQuery(TASK_STATUSES, Map.of("events", events));
        query.setResultClassList(List.of(EasyLocalEventModel.class, EasyEventStatusType.class));
        final Map<EasyLocalEventModel, Set<EasyEventStatusType>> statuses = new HashMap<>();
        flexibleSearchService.<List<Object>>search(query).getResult()
                .forEach(row -> statuses.computeIfAbsent((EasyLocalEventModel) row.get(0), localEvent -> new HashSet<>()).add((EasyEventStatusType) row.get(1)));
        return statuses;
    }

    @Override
    public Optional<EasyEventModel> findLatestRepositoryEvent(final EasyRepositoryModel repository, final EasyEventTypeEnum type) {
        final Map<String, Object> parameters = new HashMap<>(Map.of("repository", repository));
        if (null != type) {
            parameters.put("type", type);
        }
        return this.searchFirst(OF_REPOSITORY + (null == type ? "" : " AND {type} = ?type") + " ORDER BY {start} DESC, {pk} DESC", parameters);
    }

    @Override
    public List<EasyEventModel> findLatestExtensionEvents() {
        return this.search(LATEST_OF_ALL_EXTENSIONS, Map.of());
    }

    @Override
    public List<EasyEventModel> findLatestRepositoryEvents() {
        return this.search(LATEST_OF_REPOSITORIES, Map.of());
    }

    @Override
    public List<EasyEventModel> findExtensionEvents(final EasyExtensionModel extension, final EasyEventTypeEnum type, final int count) {
        final Map<String, Object> parameters = new HashMap<>(Map.of("extension", extension));
        if (null != type) {
            parameters.put("type", type);
        }
        final FlexibleSearchQuery query = new FlexibleSearchQuery(OF_EXTENSION + (null == type ? "" : " AND {type} = ?type") + LAST_FIRST, parameters);
        query.setCount(count);
        return existingItemsSearch.search(query);
    }

    @Override
    public Optional<String> findNodeType(final String nodeId) {
        final FlexibleSearchQuery query = new FlexibleSearchQuery(NODE_TYPE, Map.of("nodeId", nodeId));
        query.setResultClassList(List.of(String.class));
        query.setCount(1);
        return flexibleSearchService.<String>search(query).getResult().stream().filter(Objects::nonNull).findFirst();
    }

    @Override
    public Optional<String> findLatestEventCode() {
        final FlexibleSearchQuery query = new FlexibleSearchQuery(CODE_BY_START);
        query.setResultClassList(List.of(String.class));
        query.setCount(1);
        return flexibleSearchService.<String>search(query).getResult().stream().findFirst();
    }

    private <T> List<T> search(final String query, final Map<String, Object> parameters) {
        return existingItemsSearch.search(new FlexibleSearchQuery(query, parameters));
    }

    private Optional<EasyEventModel> searchFirst(final String text, final Map<String, Object> parameters) {
        final FlexibleSearchQuery query = new FlexibleSearchQuery(text, parameters);
        query.setCount(1);
        return existingItemsSearch.<EasyEventModel>search(query).stream().findFirst();
    }

    public void setExistingItemsSearch(final ExistingItemsSearch existingItemsSearch) {
        this.existingItemsSearch = existingItemsSearch;
    }

    public void setFlexibleSearchService(final FlexibleSearchService flexibleSearchService) {
        this.flexibleSearchService = flexibleSearchService;
    }
}
