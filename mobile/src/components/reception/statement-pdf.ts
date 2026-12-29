import { File, Paths } from 'expo-file-system';
import { requireOptionalNativeModule } from 'expo';

import type { Statement } from '@/lib/api/reception';

import { statementHtml, type StatementPrintInfo } from './statement-html';

export type { StatementPrintInfo };

/** Thrown when the installed app was built before printing was added. */
export class PrintUnavailableError extends Error {}

// Loaded on first use, not at startup: an app build without these native
// modules can still open every screen and only refuses to print.
async function printModules() {
  // Check first: loading a module whose native half is missing shows a red
  // error screen in development even when the error is caught.
  if (!requireOptionalNativeModule('ExpoPrint') || !requireOptionalNativeModule('ExpoSharing')) {
    throw new PrintUnavailableError('Printing is not in this app build');
  }
  try {
    const [Print, Sharing] = await Promise.all([import('expo-print'), import('expo-sharing')]);
    return { Print, Sharing };
  } catch {
    throw new PrintUnavailableError('Printing is not in this app build');
  }
}

/** File name for WhatsApp: كشف-حساب-<name>-<date>.pdf, without characters file systems refuse. */
function fileName(s: Statement) {
  const name = s.customer.name.replace(/[\\/:*?"<>|#%]+/g, ' ').trim().replace(/\s+/g, '-').slice(0, 40);
  return `كشف-حساب-${name || s.customer.id}-${s.today}.pdf`;
}

export async function printStatement(s: Statement, info: StatementPrintInfo) {
  const { Print } = await printModules();
  await Print.printAsync({ html: statementHtml(s, info) });
}

/** Builds the PDF and opens the share sheet (WhatsApp, email, …). Returns false when the phone cannot share. */
export async function shareStatement(s: Statement, info: StatementPrintInfo, dialogTitle: string): Promise<boolean> {
  const { Print, Sharing } = await printModules();
  if (!(await Sharing.isAvailableAsync())) return false;
  const { uri } = await Print.printToFileAsync({ html: statementHtml(s, info) });
  const target = new File(Paths.cache, fileName(s));
  try {
    if (target.exists) target.delete();
    new File(uri).moveSync(target);
  } catch {
    // Keep the generated name if the rename fails; the PDF is the same.
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle });
    return true;
  }
  await Sharing.shareAsync(target.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle });
  return true;
}
