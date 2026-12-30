// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The layered-picture reader is shared with Ladle: packages/suite-core/ui/layered.js. PDF.js (for .ai) stays here.
import { setPdfBase } from '/kitchen-ui/layered.js';
setPdfBase(new URL('../../vendor/pdfjs/', import.meta.url).href);
export * from '/kitchen-ui/layered.js';
