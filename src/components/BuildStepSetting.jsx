import { useState } from 'react';
import { SettingRow, FIELD_CLASS, SECONDARY_BUTTON } from './SettingControls';
import { loadAgentCommandMinutes, loadBuildStepLimit, saveAgentCommandMinutes, saveBuildStepLimit } from '../lib/config';

// A whole-number limit the user may set, or leave empty for no limit.
function LimitSetting({ id, title, description, load, save }) {
  const [draft, setDraft] = useState(() => String(load() ?? ''));
  const [invalid, setInvalid] = useState(false);

  const changeLimit = (event) => {
    const input = event.target;
    const value = input.value === '' ? null : Number(input.value);
    const valid = !input.validity.badInput && (value === null || (Number.isSafeInteger(value) && value > 0));
    setDraft(input.value);
    setInvalid(!valid);
    if (valid) save(value);
  };

  const removeLimit = () => {
    setDraft('');
    setInvalid(false);
    save(null);
  };

  return (
    <SettingRow
      id={id}
      title={title}
      description={description}
      details={invalid && <p id={`${id}-error`} role="alert" className="text-xs text-red-600">Not saved. Enter a positive whole number or clear the field for no limit.</p>}
    >
      <div className="flex w-full sm:w-44 max-w-full flex-col items-start gap-2 sm:items-end">
        <input
          type="number"
          min="1"
          step="1"
          value={draft}
          onChange={changeLimit}
          placeholder="No limit"
          aria-labelledby={id}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${id}-error` : undefined}
          className={FIELD_CLASS}
        />
        {(draft !== '' || invalid) && <button type="button" onClick={removeLimit} className={SECONDARY_BUTTON}>No limit</button>}
      </div>
    </SettingRow>
  );
}

// The most AI steps one build, or one Agent message, may take (config.js
// loadBuildStepLimit). Empty, the default, means no limit.
export default function BuildStepSetting() {
  return (
    <LimitSetting
      id="set-build-steps"
      title="AI steps per build"
      description="Each AI request (reading code, writing a file, an Agent step) is one step. A build stops at this many. Empty means no limit."
      load={loadBuildStepLimit}
      save={saveBuildStepLimit}
    />
  );
}

// The longest one Agent command may run, in minutes (config.js
// loadAgentCommandMinutes). Empty, the default, means no limit.
export function AgentCommandSetting() {
  return (
    <LimitSetting
      id="set-agent-command-minutes"
      title="Agent command time (minutes)"
      description="Longest one command may run on the Agent's computer. With no limit, it runs as long as the Agent asks (30 min default). Pollinations charges for this time."
      load={loadAgentCommandMinutes}
      save={saveAgentCommandMinutes}
    />
  );
}
