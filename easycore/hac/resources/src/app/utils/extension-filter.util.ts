/*
 * [y] hybris Platform
 *
 * Copyright (c) 2026 SAP SE or an SAP affiliate company. All rights reserved.
 *
 * This software is the confidential and proprietary information of SAP
 * ("Confidential Information"). You shall not disclose such Confidential
 * Information and shall use it only in accordance with the terms of the
 * license agreement you entered into with SAP.
 */

import type { Extension } from '../models';

/** If the text is in the name, the description, a tag, an author or the id */
export function matchesSearch(extension: Extension, search: string): boolean {
  const text = search.trim().toLowerCase();
  if (!text) return true;
  return [extension.name, extension.description, extension.id, ...(extension.tags ?? []), ...(extension.authors ?? [])]
    .some((value) => value?.toLowerCase().includes(text));
}
