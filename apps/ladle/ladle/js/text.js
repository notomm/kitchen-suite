// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// T('key') = Ladle's own interface text: packages/suite-core/i18n/en/ui/ladle.json (docs/LOCALIZATION.md).
import { t } from '/kitchen-ui/i18n.js';
export const T = (k, v) => t('ladle:' + k, v);
