/*
 * Copyright (c) 2023 SAP SE or an SAP affiliate company. All rights reserved.
 */

package com.sap.cx.boosters.easy.core.repository.populator;

import com.sap.cx.boosters.easy.core.data.EasyExtension;
import com.sap.cx.boosters.easy.core.data.EasyRepository;
import com.sap.cx.boosters.easy.core.enums.EasyEventStatusType;
import com.sap.cx.boosters.easy.core.enums.EasyEventTypeEnum;
import com.sap.cx.boosters.easy.core.event.dao.EasyEventDao;
import com.sap.cx.boosters.easy.core.event.service.EasyEventService;
import com.sap.cx.boosters.easy.core.event.service.EasyLastEvent;
import com.sap.cx.boosters.easy.core.event.validation.EasyExtensionPrerequisitesChecker;
import com.sap.cx.boosters.easy.core.model.EasyEventModel;
import com.sap.cx.boosters.easy.core.model.EasyExtensionModel;
import com.sap.cx.boosters.easy.core.model.EasyRepositoryModel;
import com.sap.cx.boosters.easy.core.model.EasySystemGitRepositoryModel;
import com.sap.cx.boosters.easy.core.repository.operation.EasyRepositoryOperations;
import de.hybris.platform.converters.Populator;
import de.hybris.platform.servicelayer.dto.converter.ConversionException;
import de.hybris.platform.servicelayer.dto.converter.Converter;
import de.hybris.platform.servicelayer.internal.dao.GenericDao;
import org.apache.commons.collections4.CollectionUtils;
import org.apache.commons.collections4.ListUtils;
import org.apache.commons.lang3.BooleanUtils;

import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * This populator populates the {@link EasyRepository} attributes from {@link EasyRepositoryModel}
 */
public class EasyRepositoryModelToDomainPopulator implements Populator<EasyRepositoryModel, EasyRepository> {

    private Converter<EasyExtensionModel, EasyExtension> easyExtensionModelToDomainConverter;

    private EasyEventDao easyEventDao;

    private EasyEventService easyEventService;

    private Populator<EasyLastEvent, EasyExtension> easyLastEventPopulator;

    private GenericDao<EasyExtensionModel> easyExtensionGenericDao;

    private EasyExtensionPrerequisitesChecker easyExtensionPrerequisitesChecker;

    @Override
    public void populate(final EasyRepositoryModel model, final EasyRepository domain) throws ConversionException {
        domain.setCode(model.getCode());
        domain.setName(model.getName());
        domain.setLocation(model.getLocation());
        domain.setValidated(model.getValidated());
        domain.setSystem(model instanceof EasySystemGitRepositoryModel);
        domain.setBulkOperationsEnabled(Boolean.TRUE.equals(model.getBulkOperationsEnabled()));
        easyEventDao.findLatestRepositoryEvent(model, EasyEventTypeEnum.UPDATE_REPOSITORY).ifPresent(lastUpdate -> {
            domain.setLastUpdateEventId(lastUpdate.getCode());
            domain.setLastUpdateStatus(lastUpdate.getStatus().getCode());
            domain.setLastUpdateTime(lastUpdate.getStart());
        });
        if (domain.isBulkOperationsEnabled()) {
            easyEventDao.findLatestRepositoryEvent(model, null)
                    .filter(event -> EasyRepositoryOperations.isRepositoryOperation(event.getType()) && event.getStatus() == EasyEventStatusType.RUNNING)
                    .ifPresent(event -> domain.setRunningEventId(event.getCode()));
        }
        domain.setExtensions(CollectionUtils.isEmpty(model.getExtensions()) ? Collections.emptyList() : this.convertExtensions(model));
    }

    /**
     * The list can have hundreds of extensions with many events each, so the number of searches does not depend on them.
     */
    private List<EasyExtension> convertExtensions(final EasyRepositoryModel model) {
        final Map<EasyExtensionModel, EasyLastEvent> lastEvents = easyEventService.getLastExtensionEvents(model);
        final Collection<EasyExtensionModel> installed = easyExtensionGenericDao.find(Map.of(EasyExtensionModel.INSTALLED, Boolean.TRUE));
        return model.getExtensions().stream().map(extension -> {
            final EasyExtension data = easyExtensionModelToDomainConverter.convert(extension);
            final EasyLastEvent lastEvent = lastEvents.get(extension);
            if (null != lastEvent) {
                easyLastEventPopulator.populate(lastEvent, data);
            }
            if (!BooleanUtils.isTrue(extension.getInstalled())) {
                data.setMissingRequirements(ListUtils.union(easyExtensionPrerequisitesChecker.findSystemProblems(extension),
                        easyExtensionPrerequisitesChecker.findMissingExtensions(extension, installed)));
            }
            return data;
        }).toList();
    }

    /**
     * Sets easy extension model to domain converter.
     *
     * @param easyExtensionModelToDomainConverter the easy extension model to domain converter
     */
    public void setEasyExtensionModelToDomainConverter(final Converter<EasyExtensionModel, EasyExtension> easyExtensionModelToDomainConverter) {
        this.easyExtensionModelToDomainConverter = easyExtensionModelToDomainConverter;
    }

    public void setEasyEventDao(final EasyEventDao easyEventDao) {
        this.easyEventDao = easyEventDao;
    }

    public void setEasyEventService(final EasyEventService easyEventService) {
        this.easyEventService = easyEventService;
    }

    public void setEasyLastEventPopulator(final Populator<EasyLastEvent, EasyExtension> easyLastEventPopulator) {
        this.easyLastEventPopulator = easyLastEventPopulator;
    }

    public void setEasyExtensionGenericDao(final GenericDao<EasyExtensionModel> easyExtensionGenericDao) {
        this.easyExtensionGenericDao = easyExtensionGenericDao;
    }

    public void setEasyExtensionPrerequisitesChecker(final EasyExtensionPrerequisitesChecker easyExtensionPrerequisitesChecker) {
        this.easyExtensionPrerequisitesChecker = easyExtensionPrerequisitesChecker;
    }
}
