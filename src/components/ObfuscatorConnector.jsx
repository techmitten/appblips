import { CircleCheck, Info } from 'lucide-react';
import { SettingRow, Switch } from './SettingControls';
import { CONNECTOR_DEFINITIONS } from '../lib/connectors';

// Settings → Tools → Obfuscator. Native like SEO and My images: no key and no
// account, just a global switch. It acts only at publish time (PublishDialog
// runs lib/obfuscate.js when this is on), so there is nothing to connect and
// nothing for the AI to use.
export default function ObfuscatorConnector({ state, onChange }) {
  const { page } = CONNECTOR_DEFINITIONS.obfuscator;
  return (
    <>
      <SettingRow id="set-obfuscator" title="Enable Obfuscator" description={page.enableDescription}>
        <Switch checked={state.enabled} onChange={(enabled) => onChange({ enabled })} labelledBy="set-obfuscator" />
      </SettingRow>
      {state.enabled && (
        <p role="status" className="inline-flex items-start gap-1.5 pt-3 text-xs text-emerald-600">
          <CircleCheck size={14} className="mt-px shrink-0" aria-hidden="true" />{page.connected}
        </p>
      )}
      <p className="inline-flex items-start gap-1.5 py-3 text-xs leading-snug text-slate-600">
        <Info size={14} className="mt-px shrink-0" aria-hidden="true" />
        Obfuscation makes code harder to read, not impossible, and it runs only when you publish. Your saved project and exports keep the readable code.
      </p>
    </>
  );
}
