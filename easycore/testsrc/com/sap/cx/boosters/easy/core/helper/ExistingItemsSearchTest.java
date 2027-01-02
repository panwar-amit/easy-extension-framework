/*
 * Copyright (c) 2026 SAP SE or an SAP affiliate company. All rights reserved.
 */
package com.sap.cx.boosters.easy.core.helper;

import com.sap.cx.boosters.easy.core.model.EasyEventModel;
import de.hybris.bootstrap.annotations.UnitTest;
import de.hybris.platform.core.PK;
import de.hybris.platform.jalo.JaloObjectNoLongerValidException;
import de.hybris.platform.servicelayer.exceptions.ModelLoadingException;
import de.hybris.platform.servicelayer.model.ModelService;
import de.hybris.platform.servicelayer.search.FlexibleSearchQuery;
import de.hybris.platform.servicelayer.search.FlexibleSearchService;
import de.hybris.platform.servicelayer.search.SearchResult;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@UnitTest
class ExistingItemsSearchTest {

    private final FlexibleSearchService flexibleSearchService = mock(FlexibleSearchService.class);

    @SuppressWarnings("unchecked")
    private final SearchResult<Object> result = mock(SearchResult.class);

    private final ModelService modelService = mock(ModelService.class);

    private final ExistingItemsSearch search = new ExistingItemsSearch();

    @BeforeEach
    void setUp() {
        when(flexibleSearchService.search(any(FlexibleSearchQuery.class))).thenReturn(result);
        search.setFlexibleSearchService(flexibleSearchService);
        search.setModelService(modelService);
    }

    @Test
    void itemsThatAreRemovedWhileTheResultIsReadAreLeftOut() {
        final EasyEventModel event = mock(EasyEventModel.class);
        final PK left = PK.fromLong(2);
        // The items are loaded one by one after the failure
        when(result.getResult()).thenThrow(removed()).thenReturn(List.of(PK.fromLong(1), left, PK.fromLong(3)));
        when(modelService.get(PK.fromLong(1))).thenThrow(removed());
        when(modelService.get(left)).thenReturn(event);
        when(modelService.get(PK.fromLong(3))).thenThrow(new ModelLoadingException("no item"));

        assertEquals(List.of(event), search.search(new FlexibleSearchQuery("SELECT {pk} FROM {EasyEvent}")));
    }

    @Test
    void removedItemCanAlsoBeNull() {
        final EasyEventModel event = mock(EasyEventModel.class);
        when(result.getResult()).thenReturn(Arrays.asList(null, event));

        assertEquals(List.of(event), search.search(new FlexibleSearchQuery("SELECT {pk} FROM {EasyEvent}")));
    }

    private static JaloObjectNoLongerValidException removed() {
        return new JaloObjectNoLongerValidException(PK.fromLong(1), new IllegalStateException(), "removed", 0);
    }
}
