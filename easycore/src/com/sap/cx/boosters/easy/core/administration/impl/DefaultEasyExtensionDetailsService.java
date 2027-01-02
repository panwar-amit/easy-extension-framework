/*
 * Copyright (c) 2027 SAP SE or an SAP affiliate company. All rights reserved.
 */
package com.sap.cx.boosters.easy.core.administration.impl;

import com.sap.cx.boosters.easy.core.administration.EasyExtensionDetailsService;
import com.sap.cx.boosters.easy.core.data.EasyExtension;
import com.sap.cx.boosters.easy.core.data.EasyExtensionDetailsData;
import com.sap.cx.boosters.easy.core.data.EasyExtensionNodeData;
import com.sap.cx.boosters.easy.core.data.EasyLastEventData;
import com.sap.cx.boosters.easy.core.data.EasyRequirementData;
import com.sap.cx.boosters.easy.core.enums.EasyEventStatusType;
import com.sap.cx.boosters.easy.core.enums.EasyEventTypeEnum;
import com.sap.cx.boosters.easy.core.enums.EasyExtensionTaskType;
import com.sap.cx.boosters.easy.core.enums.ExtensionVersionType;
import com.sap.cx.boosters.easy.core.event.dao.EasyEventDao;
import com.sap.cx.boosters.easy.core.event.log.EasyEventLogData;
import com.sap.cx.boosters.easy.core.event.log.EasyLocalEventLogData;
import com.sap.cx.boosters.easy.core.event.log.EasyTaskLogData;
import com.sap.cx.boosters.easy.core.event.service.EasyLastEvent;
import com.sap.cx.boosters.easy.core.event.validation.EasyExtensionPrerequisitesChecker;
import com.sap.cx.boosters.easy.core.extension.EasyExtensionService;
import com.sap.cx.boosters.easy.core.model.EasyEventModel;
import com.sap.cx.boosters.easy.core.model.EasyExtensionModel;
import com.sap.cx.boosters.easy.core.model.EasyExtensionTaskModel;
import com.sap.cx.boosters.easy.core.model.EasyLocalEventModel;
import de.hybris.platform.cluster.PingBroadcastHandler;
import de.hybris.platform.converters.Populator;
import de.hybris.platform.servicelayer.cluster.ClusterService;
import de.hybris.platform.servicelayer.dto.converter.Converter;
import org.apache.commons.collections4.CollectionUtils;
import org.apache.commons.collections4.MapUtils;
import org.apache.commons.lang3.BooleanUtils;
import org.apache.commons.lang3.StringUtils;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * The default implementation of {@link EasyExtensionDetailsService}
 */
public class DefaultEasyExtensionDetailsService implements EasyExtensionDetailsService {

    private static final int MAX_MESSAGE_LENGTH = 1000;

    /** Enough to find the installation of a version that has failed some times */
    private static final int MAX_INSTALLATIONS = 20;

    /** A log entry starts with its time and its level, see EasyLogEventListener */
    private static final Pattern LOG_ENTRY = Pattern.compile("^\\S+ - \\[(?<level>[A-Z]+)] - (?<text>.*)$", Pattern.DOTALL);

    private static final Pattern EXCEPTION_NAME = Pattern.compile("^(?:[\\w$]+\\.)+(?<name>[\\w$]+)(?:: )?");

    private EasyExtensionService easyExtensionService;

    private EasyExtensionPrerequisitesChecker easyExtensionPrerequisitesChecker;

    private EasyEventDao easyEventDao;

    private ClusterService clusterService;

    private Converter<EasyExtensionModel, EasyExtension> easyExtensionModelToDomainConverter;

    private Populator<EasyLastEvent, EasyExtension> easyLastEventPopulator;

    private Converter<EasyEventModel, EasyEventLogData> eventLogDataConverter;

    @Override
    public EasyExtensionDetailsData getDetails(final String repositoryCode, final String extensionId) {
        final EasyExtensionModel model = easyExtensionService.getExtensionForRepositoryCodeAndExtensionId(repositoryCode, extensionId);
        final EasyExtension extension = easyExtensionModelToDomainConverter.convert(model);
        final EasyExtensionDetailsData details = new EasyExtensionDetailsData();
        details.setExtension(extension);
        details.setRequirements(easyExtensionPrerequisitesChecker.findRequirements(model));
        details.setRequiredBy(easyExtensionPrerequisitesChecker.findDirectDependents(model).stream().map(DefaultEasyExtensionDetailsService::toDependent).toList());
        this.findInstallation(model).ifPresent(event -> {
            details.setInstalledAt(event.getStart());
            details.setInstalledBy(getUser(event));
        });
        easyEventDao.findExtensionEvents(model, null, 1).stream().findFirst().ifPresent(event -> {
            // The status is calculated, so it is read only once for all parts of the page
            final EasyEventStatusType status = event.getStatus();
            easyLastEventPopulator.populate(new EasyLastEvent(event, status), extension);
            details.setLastEvent(this.toEventData(event, status));
        });
        return details;
    }

    /** The event that has brought the installed version. */
    private Optional<EasyEventModel> findInstallation(final EasyExtensionModel extension) {
        if (!BooleanUtils.isTrue(extension.getInstalled())) {
            return Optional.empty();
        }
        final String version = MapUtils.emptyIfNull(extension.getVersion()).get(ExtensionVersionType.INSTALLED);
        final String revision = MapUtils.emptyIfNull(extension.getRevision()).get(ExtensionVersionType.INSTALLED);
        final List<EasyEventModel> events = easyEventDao.findExtensionEvents(extension, EasyEventTypeEnum.INSTALL_EXTENSION, MAX_INSTALLATIONS).stream()
                .filter(event -> Objects.equals(version, event.getExtensionVersion()) && Objects.equals(revision, event.getRepositoryRevision())).toList();
        // It can have failed on another node, and the version is installed all the same
        return events.stream().filter(event -> event.getStatus() == EasyEventStatusType.SUCCESS || event.getStatus() == EasyEventStatusType.WARNING).findFirst()
                .or(() -> events.stream().findFirst());
    }

    private EasyLastEventData toEventData(final EasyEventModel event, final EasyEventStatusType status) {
        final EasyLastEventData data = new EasyLastEventData();
        data.setEventId(event.getCode());
        data.setType(event.getType().getCode());
        data.setStatus(status.getCode());
        data.setStartup(BooleanUtils.isTrue(event.getStartup()));
        data.setStart(event.getStart());
        data.setUser(getUser(event));
        data.setVersion(event.getExtensionVersion());
        final List<EasyLocalEventModel> localEvents = CollectionUtils.emptyIfNull(event.getLocalEvents()).stream().sorted(Comparator.comparing(EasyLocalEventModel::getStart)).toList();
        data.setNodes(this.toNodes(event, status, localEvents));
        data.setTypesTakenBack(event.getType() == EasyEventTypeEnum.INSTALL_EXTENSION && localEvents.stream().anyMatch(DefaultEasyExtensionDetailsService::hasTakenBackTypes));
        return data;
    }

    private List<EasyExtensionNodeData> toNodes(final EasyEventModel event, final EasyEventStatusType status, final List<EasyLocalEventModel> localEvents) {
        final Set<String> present = this.getNodeIds();
        final Map<String, EasyLocalEventLogData> logs = this.readLogs(event, status);
        final List<EasyExtensionNodeData> nodes = new ArrayList<>();
        for (final EasyLocalEventModel localEvent : localEvents) {
            final EasyExtensionNodeData node = toNode(localEvent.getNodeId(), localEvent.getNodeType());
            node.setStatus(localEvent.getStatus().getCode());
            node.setLeft(!present.isEmpty() && !present.contains(localEvent.getNodeId()));
            final EasyLocalEventLogData nodeLogs = logs.get(localEvent.getCode());
            if (null != nodeLogs) {
                addProblem(node, localEvent, nodeLogs);
            }
            nodes.add(node);
        }
        // A node that starts is the only one that gets its event
        if (!BooleanUtils.isTrue(event.getStartup())) {
            final Set<String> involved = localEvents.stream().map(EasyLocalEventModel::getNodeId).collect(Collectors.toSet());
            present.stream().filter(id -> !involved.contains(id)).sorted().forEach(id -> {
                final EasyExtensionNodeData node = toNode(id, easyEventDao.findNodeType(id).orElse("node"));
                node.setStatus(status == EasyEventStatusType.RUNNING ? "WAITING" : "NOT_STARTED");
                nodes.add(node);
            });
        }
        return nodes;
    }

    /** Only if there is something to explain, because the logs can be long. */
    private Map<String, EasyLocalEventLogData> readLogs(final EasyEventModel event, final EasyEventStatusType status) {
        final Map<String, EasyLocalEventLogData> logs = new HashMap<>();
        if (status == EasyEventStatusType.FAILED || status == EasyEventStatusType.WARNING) {
            MapUtils.emptyIfNull(eventLogDataConverter.convert(event).getClusterLogData()).values().stream().flatMap(Collection::stream)
                    .forEach(node -> logs.put(node.getLocalEventId(), node));
        }
        return logs;
    }

    private static void addProblem(final EasyExtensionNodeData node, final EasyLocalEventModel localEvent, final EasyLocalEventLogData logs) {
        final Map<EasyExtensionTaskType, EasyTaskLogData> tasks = MapUtils.emptyIfNull(logs.getLogs());
        findTask(tasks, EasyEventStatusType.FAILED).ifPresentOrElse(task -> {
            // A check before the first step does not count for the status of the local event
            node.setStatus(EasyEventStatusType.FAILED.getCode());
            addProblem(node, localEvent, task, tasks.get(task), "ERROR");
        }, () -> findTask(tasks, EasyEventStatusType.WARNING).ifPresent(task -> addProblem(node, localEvent, task, tasks.get(task), "WARN")));
    }

    private static Optional<EasyExtensionTaskType> findTask(final Map<EasyExtensionTaskType, EasyTaskLogData> tasks, final EasyEventStatusType status) {
        return tasks.entrySet().stream().filter(entry -> status.getCode().equals(entry.getValue().getStatus())).map(Map.Entry::getKey).findFirst();
    }

    private static void addProblem(final EasyExtensionNodeData node, final EasyLocalEventModel localEvent, final EasyExtensionTaskType task, final EasyTaskLogData logs, final String level) {
        node.setTask(task.getCode());
        node.setMessage(CollectionUtils.emptyIfNull(logs.getLogs()).stream().map(LOG_ENTRY::matcher).filter(Matcher::matches)
                .filter(entry -> level.equals(entry.group("level"))).map(entry -> getReason(entry.group("text"))).findFirst().orElse(null));
        final List<EasyExtensionTaskType> steps = CollectionUtils.emptyIfNull(localEvent.getTasks()).stream().map(EasyExtensionTaskModel::getType).toList();
        if (steps.contains(task)) {
            node.setStep(steps.indexOf(task) + 1);
            node.setSteps(steps.size());
        }
    }

    /**
     * @param text a message, or a stack trace
     * @return the message, or the one of the last cause
     */
    static String getReason(final String text) {
        final String cause = text.contains("\nCaused by: ") ? text.substring(text.lastIndexOf("\nCaused by: ") + "\nCaused by: ".length()) : text;
        final int trace = StringUtils.indexOfAny(cause, "\n\tat ", "\n\t... ", "\n\tSuppressed: ");
        final String message = (trace < 0 ? cause : cause.substring(0, trace)).strip();
        final Matcher name = EXCEPTION_NAME.matcher(message);
        // Without a message, the name of the exception is all there is
        final String reason = name.find() && name.end() < message.length() && message.startsWith(": ", name.end("name")) ? message.substring(name.end()) : message;
        return StringUtils.abbreviate(reason.strip(), MAX_MESSAGE_LENGTH);
    }

    /** Only the task for the types has something to take back. */
    private static boolean hasTakenBackTypes(final EasyLocalEventModel localEvent) {
        final Collection<EasyExtensionTaskModel> tasks = CollectionUtils.emptyIfNull(localEvent.getTasks());
        return tasks.stream().anyMatch(task -> task.getStatus() == EasyEventStatusType.FAILED)
                && tasks.stream().anyMatch(task -> "EASYTYPE".equals(task.getType().getCode()) && null != task.getStartTime());
    }

    /** @return the nodes that are in the cluster now, or nothing without a cluster */
    protected Set<String> getNodeIds() {
        return clusterService.isClusteringEnabled()
                ? PingBroadcastHandler.getInstance().getNodes().stream().map(node -> String.valueOf(node.getNodeID())).collect(Collectors.toSet())
                : Set.of();
    }

    private static EasyExtensionNodeData toNode(final String id, final String type) {
        final EasyExtensionNodeData node = new EasyExtensionNodeData();
        node.setId(id);
        // The same name as in the logs
        node.setName(String.format("%s-%s", type, id));
        return node;
    }

    private static EasyRequirementData toDependent(final EasyExtensionModel extension) {
        final EasyRequirementData data = new EasyRequirementData();
        data.setKind("EASY");
        data.setId(extension.getId());
        data.setName(extension.getName());
        data.setRepository(extension.getRepository().getCode());
        data.setVersion(MapUtils.emptyIfNull(extension.getVersion()).get(ExtensionVersionType.INSTALLED));
        data.setState("DONE");
        return data;
    }

    private static String getUser(final EasyEventModel event) {
        return null == event.getUser() ? null : event.getUser().getUid();
    }

    public void setEasyExtensionService(final EasyExtensionService easyExtensionService) {
        this.easyExtensionService = easyExtensionService;
    }

    public void setEasyExtensionPrerequisitesChecker(final EasyExtensionPrerequisitesChecker easyExtensionPrerequisitesChecker) {
        this.easyExtensionPrerequisitesChecker = easyExtensionPrerequisitesChecker;
    }

    public void setEasyEventDao(final EasyEventDao easyEventDao) {
        this.easyEventDao = easyEventDao;
    }

    public void setClusterService(final ClusterService clusterService) {
        this.clusterService = clusterService;
    }

    public void setEasyExtensionModelToDomainConverter(final Converter<EasyExtensionModel, EasyExtension> easyExtensionModelToDomainConverter) {
        this.easyExtensionModelToDomainConverter = easyExtensionModelToDomainConverter;
    }

    public void setEasyLastEventPopulator(final Populator<EasyLastEvent, EasyExtension> easyLastEventPopulator) {
        this.easyLastEventPopulator = easyLastEventPopulator;
    }

    public void setEventLogDataConverter(final Converter<EasyEventModel, EasyEventLogData> eventLogDataConverter) {
        this.eventLogDataConverter = eventLogDataConverter;
    }
}
