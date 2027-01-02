/*
 * Copyright (c) 2026 SAP SE or an SAP affiliate company. All rights reserved.
 */
package com.sap.cx.boosters.easy.core.repository.service.impl;

import java.util.List;
import de.hybris.platform.servicelayer.model.ModelService;
import org.junit.jupiter.api.Test;
import de.hybris.platform.core.PK;
import de.hybris.platform.jalo.JaloObjectNoLongerValidException;
import de.hybris.platform.servicelayer.dto.converter.Converter;
import com.sap.cx.boosters.easy.core.data.EasyRepository;
import com.sap.cx.boosters.easy.core.enums.EasyExtensionTaskType;
import com.sap.cx.boosters.easy.core.event.logger.EasyLogger;
import com.sap.cx.boosters.easy.core.exception.EasyCoreException;
import com.sap.cx.boosters.easy.core.helper.EasyHelper;
import com.sap.cx.boosters.easy.core.helper.ExistingItemsSearch;
import com.sap.cx.boosters.easy.core.model.EasyLocalEventModel;
import com.sap.cx.boosters.easy.core.model.EasyRepositoryModel;
import com.sap.cx.boosters.easy.core.repository.provider.EasyRepositoryProvider;
import de.hybris.bootstrap.annotations.UnitTest;
import de.hybris.platform.servicelayer.exceptions.ModelSavingException;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

import java.util.Map;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@UnitTest
class DefaultEasyRepositoryServiceUnitTest {

    static Stream<Exception> failures() {
        return Stream.of(new EasyCoreException("manifest"), new ModelSavingException("interceptor"), new IllegalStateException("other"));
    }

    @ParameterizedTest
    @MethodSource("failures")
    void eachFailureEndsTheTask(final Exception failure) throws EasyCoreException {
        final EasyRepositoryModel repository = mock(EasyRepositoryModel.class);
        when(repository.getItemtype()).thenReturn("type");
        final EasyLocalEventModel event = mock(EasyLocalEventModel.class);
        final EasyLogger easyLogger = mock(EasyLogger.class);
        final EasyHelper easyHelper = mock(EasyHelper.class);
        when(easyHelper.parseEasyExtensions(repository)).thenThrow(failure);
        @SuppressWarnings("unchecked")
        final EasyRepositoryProvider<EasyRepositoryModel> provider = mock(EasyRepositoryProvider.class);
        final DefaultEasyRepositoryService service = new DefaultEasyRepositoryService();
        service.setEasyLogger(easyLogger);
        service.setEasyHelper(easyHelper);
        service.setRepositoryProviders(Map.of("type", provider));

        assertSame(failure, assertThrows(Exception.class, () -> service.updateRepository(repository, event, true)));

        verify(easyLogger).logError(event, EasyExtensionTaskType.UPDATEREPOSITORY, failure);
        verify(easyLogger, never()).logEnd(any(), any());
    }

    @Test
    @SuppressWarnings("unchecked")
    void otherRepositoriesAreShownIfOneCannotBeRead() {
        final EasyRepositoryModel broken = mock(EasyRepositoryModel.class);
        when(broken.getCode()).thenReturn("broken");
        when(broken.getPk()).thenReturn(PK.fromLong(1));
        final EasyRepositoryModel good = mock(EasyRepositoryModel.class);
        final ExistingItemsSearch search = mock(ExistingItemsSearch.class);
        when(search.<EasyRepositoryModel>search(any())).thenReturn(List.of(broken, good));
        final EasyRepository shown = EasyRepository.instance().withCode("good");
        final Converter<EasyRepositoryModel, EasyRepository> converter = mock(Converter.class);
        when(converter.convert(broken)).thenThrow(new IllegalStateException("broken"));
        when(converter.convert(good)).thenReturn(shown);
        final DefaultEasyRepositoryService service = new DefaultEasyRepositoryService();
        service.setExistingItemsSearch(search);
        service.setRepositoryModelToDomainConverter(converter);
        service.setModelService(mock(ModelService.class));

        final List<EasyRepository> repositories = service.getRepositories();

        assertEquals(List.of("broken", "good"), repositories.stream().map(EasyRepository::getCode).toList());
        assertTrue(repositories.getFirst().isUnreadable());
        assertSame(shown, repositories.getLast());
        assertFalse(shown.isUnreadable());
    }

    @Test
    @SuppressWarnings("unchecked")
    void repositoryIsReadAgainIfOneOfItsExtensionsIsRemovedMeanwhile() {
        final EasyRepositoryModel repository = mock(EasyRepositoryModel.class);
        when(repository.getPk()).thenReturn(PK.fromLong(1));
        final ExistingItemsSearch search = mock(ExistingItemsSearch.class);
        when(search.<EasyRepositoryModel>search(any())).thenReturn(List.of(repository));
        final EasyRepository shown = EasyRepository.instance().withCode("shop");
        final Converter<EasyRepositoryModel, EasyRepository> converter = mock(Converter.class);
        when(converter.convert(repository)).thenThrow(new IllegalStateException("object no longer valid")).thenReturn(shown);
        final ModelService modelService = mock(ModelService.class);
        final DefaultEasyRepositoryService service = new DefaultEasyRepositoryService();
        service.setExistingItemsSearch(search);
        service.setRepositoryModelToDomainConverter(converter);
        service.setModelService(modelService);

        assertEquals(List.of(shown), service.getRepositories());
        assertFalse(shown.isUnreadable());
        verify(modelService).refresh(repository);
    }

    @Test
    @SuppressWarnings("unchecked")
    void repositoryThatIsRemovedWhileItIsReadIsLeftOut() {
        final EasyRepositoryModel removed = mock(EasyRepositoryModel.class);
        when(removed.getPk()).thenReturn(PK.fromLong(1));
        final EasyRepositoryModel good = mock(EasyRepositoryModel.class);
        final ExistingItemsSearch search = mock(ExistingItemsSearch.class);
        when(search.<EasyRepositoryModel>search(any())).thenReturn(List.of(removed, good));
        final EasyRepository shown = EasyRepository.instance().withCode("good");
        final Converter<EasyRepositoryModel, EasyRepository> converter = mock(Converter.class);
        when(converter.convert(removed)).thenThrow(new IllegalStateException("object no longer valid"));
        when(converter.convert(good)).thenReturn(shown);
        final DefaultEasyRepositoryService service = new DefaultEasyRepositoryService();
        service.setExistingItemsSearch(search);
        service.setRepositoryModelToDomainConverter(converter);
        final ModelService modelService = mock(ModelService.class);
        doThrow(new IllegalStateException("object no longer valid")).when(modelService).refresh(removed);
        service.setModelService(modelService);

        assertEquals(List.of(shown), service.getRepositories());
    }

    @Test
    @SuppressWarnings("unchecked")
    void repositoryThatIsRemovedAfterTheSecondAttemptIsLeftOut() {
        final EasyRepositoryModel removed = mock(EasyRepositoryModel.class);
        when(removed.getPk()).thenReturn(PK.fromLong(1));
        when(removed.getName()).thenThrow(new JaloObjectNoLongerValidException(PK.fromLong(1), new IllegalStateException(), "removed", 0));
        final ExistingItemsSearch search = mock(ExistingItemsSearch.class);
        when(search.<EasyRepositoryModel>search(any())).thenReturn(List.of(removed));
        final Converter<EasyRepositoryModel, EasyRepository> converter = mock(Converter.class);
        when(converter.convert(removed)).thenThrow(new IllegalStateException("object no longer valid"));
        final DefaultEasyRepositoryService service = new DefaultEasyRepositoryService();
        service.setExistingItemsSearch(search);
        service.setRepositoryModelToDomainConverter(converter);
        service.setModelService(mock(ModelService.class));

        assertEquals(List.of(), service.getRepositories());
    }
}
