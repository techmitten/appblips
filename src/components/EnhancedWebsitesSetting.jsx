import { SettingRow, Switch, FIELD_CLASS } from './SettingControls';
import useEnhancedWebsites, { setEnhancedWebsites, setEnhancedStyle } from '../hooks/useEnhancedWebsites';
import { ENHANCED_STYLES } from '../lib/enhancedWebsites';

// Settings → AI: the Enhanced websites switch and, while it is on, the style.
// The Website Studio composer has the same controls (EnhancedWebsiteControl).
export function EnhancedWebsitesSetting() {
  const { on, style } = useEnhancedWebsites();
  return (
    <>
      <SettingRow
        id="set-enhanced-websites"
        title="Enhanced websites"
        description="New websites are designed after today's most popular web designs: bold type, rich layouts and polished details. Applies to the Website Studio."
      >
        <Switch checked={on} onChange={setEnhancedWebsites} labelledBy="set-enhanced-websites" />
      </SettingRow>
      {on && (
        <SettingRow id="set-enhanced-style" title="Enhanced website style" description="Auto lets the AI pick the style that fits each website.">
          <select
            value={style}
            onChange={(event) => setEnhancedStyle(event.target.value)}
            aria-labelledby="set-enhanced-style"
            className={`${FIELD_CLASS} sm:w-56`}
          >
            <option value="auto">Auto</option>
            {ENHANCED_STYLES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </SettingRow>
      )}
    </>
  );
}
