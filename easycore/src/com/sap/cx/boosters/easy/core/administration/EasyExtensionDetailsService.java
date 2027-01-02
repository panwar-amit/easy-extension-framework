/*
 * Copyright (c) 2027 SAP SE or an SAP affiliate company. All rights reserved.
 */
package com.sap.cx.boosters.easy.core.administration;

import com.sap.cx.boosters.easy.core.data.EasyExtensionDetailsData;

/**
 * Collects what a page shows about one extension.
 */
public interface EasyExtensionDetailsService {

    /**
     * @param repositoryCode the code of the repository
     * @param extensionId    the id of the extension
     * @return the extension with its requirements and its last event, all read at the same time
     */
    EasyExtensionDetailsData getDetails(String repositoryCode, String extensionId);
}
