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
import { createMockExtension } from '../../test-utils';
import { matchesSearch } from './extension-filter.util';

describe('matchesSearch', () => {
  const extension = createMockExtension({ id: 'acme-gateway', name: 'Payment Gateway', description: 'Real-time analytics', tags: ['finance'], authors: ['Alice Smith'] });

  it.each(['p', 'payment', 'REAL-TI', 'financ', 'alice ', ' pay', 'acme-gate', ''])('finds "%s"', (text) => expect(matchesSearch(extension, text)).toBe(true));

  it('does not find other texts', () => expect(matchesSearch(extension, 'nope12')).toBe(false));

  it('also compares short texts', () => expect(matchesSearch(extension, 'xyz')).toBe(false));
});
