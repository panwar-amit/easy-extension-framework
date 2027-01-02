/*
 * Copyright (c) 2027 SAP SE or an SAP affiliate company. All rights reserved.
 */
package com.sap.cx.boosters.easy.core.helper;

import de.hybris.platform.core.PK;
import de.hybris.platform.jalo.JaloObjectNoLongerValidException;
import de.hybris.platform.servicelayer.exceptions.ModelLoadingException;
import de.hybris.platform.servicelayer.model.ModelService;
import de.hybris.platform.servicelayer.search.FlexibleSearchQuery;
import de.hybris.platform.servicelayer.search.FlexibleSearchService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.List;
import java.util.Objects;
import java.util.Optional;

/**
 * Searches items that can be removed by somebody else at the same time, and leaves out the removed ones.
 */
public class ExistingItemsSearch {

    private static final Logger LOG = LoggerFactory.getLogger(ExistingItemsSearch.class);

    private FlexibleSearchService flexibleSearchService;

    private ModelService modelService;

    /**
     * The result of a search loads its items when they are read. Reading them here loads them together, and later references to them find them in the cache.
     *
     * @param query a query that selects only the PK of the items
     * @param <T>   the type of the items
     * @return the items that still exist
     */
    public <T> List<T> search(final FlexibleSearchQuery query) {
        try {
            return flexibleSearchService.<T>search(query).getResult().stream().filter(Objects::nonNull).toList();
        } catch (final JaloObjectNoLongerValidException exception) {
            LOG.debug("An item was removed while the result was read, so its items are loaded one by one", exception);
            query.setResultClassList(List.of(PK.class));
            return flexibleSearchService.<PK>search(query).getResult().stream().map(this::<T>load).flatMap(Optional::stream).toList();
        }
    }

    private <T> Optional<T> load(final PK pk) {
        try {
            return Optional.ofNullable(modelService.get(pk));
        } catch (final JaloObjectNoLongerValidException | ModelLoadingException exception) {
            LOG.debug("Item '{}' was removed", pk, exception);
            return Optional.empty();
        }
    }

    public void setFlexibleSearchService(final FlexibleSearchService flexibleSearchService) {
        this.flexibleSearchService = flexibleSearchService;
    }

    public void setModelService(final ModelService modelService) {
        this.modelService = modelService;
    }
}
