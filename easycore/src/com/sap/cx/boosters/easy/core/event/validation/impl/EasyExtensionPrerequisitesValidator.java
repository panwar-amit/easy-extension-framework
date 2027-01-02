package com.sap.cx.boosters.easy.core.event.validation.impl;

import com.sap.cx.boosters.easy.core.data.EasyRequirementData;
import com.sap.cx.boosters.easy.core.enums.EasyEventTypeEnum;
import com.sap.cx.boosters.easy.core.enums.ExtensionDependencyType;
import com.sap.cx.boosters.easy.core.enums.ExtensionVersionType;
import com.sap.cx.boosters.easy.core.event.validation.EasyExtensionPrerequisitesChecker;
import com.sap.cx.boosters.easy.core.model.EasyEventModel;
import com.sap.cx.boosters.easy.core.model.EasyExtensionModel;
import com.sap.cx.boosters.easy.core.repository.operation.EasyDependencies;
import de.hybris.platform.core.Registry;
import de.hybris.platform.servicelayer.internal.dao.GenericDao;
import org.apache.commons.collections4.CollectionUtils;
import org.apache.commons.collections4.ListUtils;
import org.apache.commons.collections4.MapUtils;
import org.apache.commons.collections4.SetUtils;
import org.apache.commons.lang3.BooleanUtils;
import org.apache.commons.lang3.StringUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import jakarta.validation.ValidationException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

public class EasyExtensionPrerequisitesValidator extends EasyRepositoryCheckoutStatusValidator implements EasyExtensionPrerequisitesChecker {

    private static final Logger LOG = LoggerFactory.getLogger(EasyExtensionPrerequisitesValidator.class);

    private static final String DONE = "DONE";

    private GenericDao<EasyExtensionModel> easyExtensionGenericDao;

    @Override
    protected void validateEvent(final EasyEventModel easyEvent) {
        super.validateEvent(easyEvent);
        if (EasyEventTypeEnum.INSTALL_EXTENSION == easyEvent.getType()) {
            LOG.debug("Validating easy extension installation prerequisites for event '{}'", easyEvent.getCode());
            final EasyExtensionModel installExtension = easyEvent.getExtension();
            final List<String> problems = ListUtils.union(this.findSystemProblems(installExtension), this.findMissingExtensions(installExtension));
            if (!problems.isEmpty()) {
                throw new ValidationException(String.join(" ", problems));
            }
            this.validateInstallConfigurations(installExtension);
            LOG.debug("Validated easy extension installation prerequisites for event '{}'", easyEvent.getCode());
        } else if (EasyEventTypeEnum.UNINSTALL_EXTENSION == easyEvent.getType()) {
            LOG.debug("Validating easy extension uninstallation prerequisites for event '{}'", easyEvent.getCode());
            final EasyExtensionModel extension = easyEvent.getExtension();
            this.validateDependentsInstallation(extension);
            LOG.debug("Validated easy extension uninstallation prerequisites for event '{}'", easyEvent.getCode());
        }
    }

    private void validateInstallConfigurations(final EasyExtensionModel extension) {
        if (StringUtils.isNotEmpty(extension.getConfigurationSchema()) && StringUtils.isEmpty(extension.getConfiguration())) {
            throw new ValidationException("This extension expects install configurations. Can't install it. Please configure the install configurations before installing it.");
        }
    }

    private void validateDependentsInstallation(final EasyExtensionModel extension) {
        final List<String> problems = this.findDependentProblems(extension);
        if (!problems.isEmpty()) {
            throw new ValidationException(String.join(" ", problems));
        }
    }

    @Override
    public List<EasyExtensionModel> findDirectDependents(final EasyExtensionModel extension) {
        return this.easyExtensionGenericDao.find(Map.of(EasyExtensionModel.INSTALLED, Boolean.TRUE)).stream()
                .filter(other -> EasyDependencies.requires(other, extension)).sorted(Comparator.comparing(EasyExtensionModel::getId)).toList();
    }

    @Override
    public List<String> findDependentProblems(final EasyExtensionModel extension) {
        final List<EasyExtensionModel> dependents = this.findDirectDependents(extension);
        return dependents.isEmpty() ? List.of() : List.of("This extension has dependent installed extensions: "
                + dependents.stream().map(dependent -> "'" + dependent.getId() + "'").collect(Collectors.joining(", "))
                + ". Can't uninstall it. Please uninstall dependent extensions before uninstalling it.");
    }

    @Override
    public List<String> findSystemProblems(final EasyExtensionModel extension) {
        final List<String> problems = new ArrayList<>();
        if (!easyCoreHelper.isSupportedEasyVersion(extension.getEasyVersion())) {
            problems.add("Easy extension is not compatible with installed easy version.");
        }
        final Set<String> required = SetUtils.emptyIfNull(MapUtils.emptyIfNull(extension.getRequires()).get(ExtensionDependencyType.COMMERCE));
        if (!required.isEmpty()) {
            final List<String> deployed = Registry.getCurrentTenant().getTenantSpecificExtensionNames();
            required.stream().filter(name -> !deployed.contains(name)).sorted()
                    .forEach(name -> problems.add("Required Commerce extension '" + name + "' not deployed. Please redeploy with required commerce extension first."));
        }
        return problems;
    }

    @Override
    public List<String> findMissingExtensions(final EasyExtensionModel extension) {
        return EasyDependencies.getRequired(extension).stream().sorted().filter(required -> CollectionUtils.isEmpty(this.easyExtensionGenericDao.find(this.getParameters(required))))
                .map(EasyExtensionPrerequisitesValidator::toProblem).toList();
    }

    @Override
    public List<String> findMissingExtensions(final EasyExtensionModel extension, final Collection<EasyExtensionModel> installed) {
        return EasyDependencies.getRequired(extension).stream().sorted().filter(required -> installed.stream().noneMatch(other -> EasyDependencies.matches(other, required)))
                .map(EasyExtensionPrerequisitesValidator::toProblem).toList();
    }

    @Override
    public List<EasyRequirementData> findRequirements(final EasyExtensionModel extension) {
        final List<EasyRequirementData> missing = new ArrayList<>();
        final List<EasyRequirementData> done = new ArrayList<>();
        final String easyVersion = MapUtils.emptyIfNull(extension.getEasyVersion()).get(ExtensionVersionType.AVAILABLE);
        final boolean compatible = easyCoreHelper.isSupportedEasyVersion(extension.getEasyVersion());
        if (!compatible || StringUtils.isNotBlank(easyVersion)) {
            (compatible ? done : missing).add(toRequirement("FRAMEWORK", easyVersion, compatible ? DONE : "NOT_COMPATIBLE"));
        }
        final List<String> deployed = Registry.getCurrentTenant().getTenantSpecificExtensionNames();
        SetUtils.emptyIfNull(MapUtils.emptyIfNull(extension.getRequires()).get(ExtensionDependencyType.COMMERCE)).stream().sorted()
                .forEach(name -> (deployed.contains(name) ? done : missing).add(toRequirement("COMMERCE", name, deployed.contains(name) ? DONE : "NOT_DEPLOYED")));

        final List<EasyExtensionModel> toInstall = new ArrayList<>();
        final List<EasyRequirementData> installed = new ArrayList<>();
        for (final String required : EasyDependencies.getRequired(extension).stream().sorted().toList()) {
            final Optional<EasyExtensionModel> found = this.findRequired(required);
            if (found.isEmpty()) {
                missing.add(toRequirement("EASY", required, "UNKNOWN"));
            } else if (BooleanUtils.isTrue(found.get().getInstalled())) {
                installed.add(toRequirement(found.get()));
            } else {
                toInstall.add(found.get());
            }
        }
        final List<EasyRequirementData> requirements = new ArrayList<>(sortForInstallation(toInstall).stream().map(EasyExtensionPrerequisitesValidator::toRequirement).toList());
        requirements.addAll(missing);
        requirements.addAll(installed);
        requirements.addAll(done);
        return requirements;
    }

    /** More than one repository can have it. The installed one counts, and one that is gone from its repository can't be installed. */
    private Optional<EasyExtensionModel> findRequired(final String required) {
        final String id = required.substring(required.indexOf(':') + 1);
        return this.easyExtensionGenericDao.find(Map.of(EasyExtensionModel.ID, id)).stream()
                .filter(other -> EasyDependencies.matches(other, required))
                .filter(other -> BooleanUtils.isTrue(other.getInstalled()) || !BooleanUtils.isTrue(other.getOrphaned()))
                .min(Comparator.comparing((EasyExtensionModel other) -> !BooleanUtils.isTrue(other.getInstalled())).thenComparing(other -> other.getRepository().getCode()));
    }

    /** An extension that another one requires comes before it. */
    private static List<EasyExtensionModel> sortForInstallation(final List<EasyExtensionModel> extensions) {
        final List<EasyExtensionModel> waiting = new ArrayList<>(extensions);
        final List<EasyExtensionModel> sorted = new ArrayList<>();
        while (!waiting.isEmpty()) {
            // If they require each other, then no order helps
            final EasyExtensionModel next = waiting.stream().filter(extension -> waiting.stream().noneMatch(other -> other != extension && EasyDependencies.requires(extension, other)))
                    .findFirst().orElse(waiting.getFirst());
            waiting.remove(next);
            sorted.add(next);
        }
        return sorted;
    }

    private static EasyRequirementData toRequirement(final EasyExtensionModel extension) {
        final boolean installed = BooleanUtils.isTrue(extension.getInstalled());
        final EasyRequirementData data = toRequirement("EASY", extension.getId(), installed ? DONE : "NOT_INSTALLED");
        data.setName(extension.getName());
        data.setRepository(extension.getRepository().getCode());
        data.setVersion(installed ? MapUtils.emptyIfNull(extension.getVersion()).get(ExtensionVersionType.INSTALLED) : null);
        return data;
    }

    private static EasyRequirementData toRequirement(final String kind, final String id, final String state) {
        final EasyRequirementData data = new EasyRequirementData();
        data.setKind(kind);
        data.setId(id);
        data.setState(state);
        return data;
    }

    private static String toProblem(final String required) {
        return "Required Easy extension '" + required + "' is not installed. Please install it first.";
    }

    protected Map<String, Object> getParameters(final String requiredExtension) {
        final Map<String, Object> params = new HashMap<>();
        if (requiredExtension.contains(":")) {
            final String[] extensionParts = requiredExtension.split(":", -1);
            if (extensionParts.length < 2 || StringUtils.isEmpty(extensionParts[0]) || StringUtils.isEmpty(extensionParts[1])) {
                throw new ValidationException("Malformed dependency identifier '" + requiredExtension + "'. Expected format: 'groupId:extensionId'.");
            }
            params.put(EasyExtensionModel.GROUPID, extensionParts[0]);
            params.put(EasyExtensionModel.ID, extensionParts[1]);
        } else {
            params.put(EasyExtensionModel.ID, requiredExtension);
        }
        params.put(EasyExtensionModel.INSTALLED, Boolean.TRUE);
        return params;
    }

    public void setEasyExtensionGenericDao(final GenericDao<EasyExtensionModel> easyExtensionGenericDao) {
        this.easyExtensionGenericDao = easyExtensionGenericDao;
    }
}
