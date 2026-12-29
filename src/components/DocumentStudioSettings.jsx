import { useEffect, useMemo, useState } from 'react';
import ModelCombobox from './ModelCombobox';
import { SelectMenu, SettingPanel } from './SettingControls';
import useProviderModels from '../hooks/useProviderModels';
import { isWideLayout, loadDocumentModel, loadDocumentReasoning, saveDocumentModel, saveDocumentReasoning, SAME_REASONING_AS_MAIN } from '../lib/config';
import { modelReasoningLevels, onModelReasoningChange } from '../lib/modelReasoning';
import { providerLabel } from '../../electron/server/providers.js';
import { EFFORT_HINTS, EFFORT_LABELS, nearestLevel } from '../../electron/server/reasoning.js';

// Settings → AI: Document studio's own model (of the saved provider; the main
// one until changed) and reasoning level (off until changed), used by
// lib/document/aiSettings.js. Saved as soon as they are picked.
// `provider`: the saved AI settings (provider.get() result), null until read.
// `mainReasoning`: the level chosen under Reasoning.
export default function DocumentStudioSettings({ provider, mainReasoning }) {
  const [picked, setPicked] = useState(loadDocumentModel);
  const [reasoning, setReasoning] = useState(loadDocumentReasoning);
  // The model list loads when the picker is first opened, not with Settings.
  const [wanted, setWanted] = useState(false);
  const ready = Boolean(provider?.enabled && provider.id && provider.model);
  const modelList = useProviderModels({
    id: ready && wanted ? provider.id : '',
    baseUrl: provider?.baseUrl || '',
    hasSavedKey: Boolean(ready && wanted && provider.hasKey),
  });
  // Loading a model list can teach the app which levels a model accepts.
  const [, setLevelsRevision] = useState(0);
  useEffect(() => onModelReasoningChange(() => setLevelsRevision((n) => n + 1)), []);
  const mainModel = provider?.model;
  const models = useMemo(() => [{ id: '', label: `Same as main model (${mainModel})` }, ...modelList.models], [mainModel, modelList.models]);
  if (!provider) return null;

  const model = ready && picked?.id === provider.id ? picked.model : '';
  const changeModel = (next) => {
    const value = next ? { id: provider.id, model: next } : null;
    setPicked(value);
    saveDocumentModel(value);
  };
  const changeReasoning = (next) => {
    setReasoning(next || null);
    saveDocumentReasoning(next || null);
  };

  const { levels, note } = modelReasoningLevels(provider.id, model || mainModel);
  const levelOptions = [
    levels.includes('none')
      ? { value: '', label: 'Off (default)', hint: EFFORT_HINTS.none }
      : { value: '', label: 'Default', hint: 'As little thinking as this model allows' },
    { value: SAME_REASONING_AS_MAIN, label: `Same as main (${EFFORT_LABELS[nearestLevel(mainReasoning, levels)]})`, hint: 'Follows the Reasoning setting below' },
    ...levels.filter((level) => level !== 'none').map((level) => ({ value: level, label: EFFORT_LABELS[level], hint: EFFORT_HINTS[level] })),
  ];

  return (
    <SettingPanel
      id="set-document-studio"
      title="Document studio"
      description={ready
        ? 'The model and reasoning the AI uses for documents. They can match your main settings or be different.'
        : 'Save an AI provider above to choose a separate model and reasoning level for documents.'}
    >
      {ready && (
        <>
          <div className="px-4 py-3.5 space-y-2">
            <div className="text-sm font-medium text-slate-800">
              Model
              <ModelCombobox
                value={model}
                onChange={changeModel}
                models={models}
                loading={wanted && modelList.loading}
                canOpen={() => { setWanted(true); return true; }}
                allowCustom
                browseWithoutKeyboard={!isWideLayout()}
                inputLabel="Document studio model"
              />
            </div>
            <p className="text-xs text-slate-500 leading-snug">Uses your saved {providerLabel(provider.id)} settings.</p>
            {modelList.error && <p role="status" className="text-xs text-slate-500">{modelList.error} Type a model ID to use another model.</p>}
          </div>
          <div className="px-4 py-3.5 space-y-1.5">
            <div className="text-sm font-medium text-slate-800">Reasoning</div>
            {levels.length ? (
              <>
                <SelectMenu
                  label="Document studio reasoning"
                  value={!reasoning || reasoning === SAME_REASONING_AS_MAIN ? reasoning ?? '' : nearestLevel(reasoning, levels)}
                  onChange={changeReasoning}
                  options={levelOptions}
                  fullWidth
                />
                <p className="text-xs text-slate-500 leading-snug">How much the AI thinks before it answers or suggests changes. Higher is slower and costs more.</p>
              </>
            ) : <p className="text-xs text-slate-500 leading-snug">{note}</p>}
          </div>
        </>
      )}
    </SettingPanel>
  );
}
