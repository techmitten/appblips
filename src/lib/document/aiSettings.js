// The model and reasoning level Document studio's AI uses: its own from
// Settings → AI → Document studio, or the defaults.
import { loadDocumentModel, loadDocumentReasoning, loadSavedReasoningEffort, SAME_REASONING_AS_MAIN } from '../config.js';
import { providerApi } from '../desktop.js';
import { modelReasoningLevels } from '../modelReasoning.js';
import { nearestLevel } from '../../../electron/server/reasoning.js';

// -> { userProvider, reasoningEffort } for llm.js requestModelText.
// `userProvider`: the saved provider with the model picked for documents, or
// undefined to use the saved one as it is. It carries no key: the saved one is
// attached outside the page (withSavedProvider).
// `reasoningEffort`: null to send none (the default), else a level the model
// accepts; following the main setting works it out as in App.jsx.
export const documentAiSettings = async () => {
  const main = await providerApi.get();
  const picked = loadDocumentModel();
  const own = picked && main.enabled && main.id === picked.id ? picked.model : null;
  const chosen = loadDocumentReasoning();
  const wanted = chosen !== SAME_REASONING_AS_MAIN ? chosen : loadSavedReasoningEffort()
    ?? modelReasoningLevels(main.id, main.model).levels.find((level) => level !== 'none')
    ?? 'low';
  return {
    userProvider: own ? { id: main.id, model: own, ...(main.baseUrl ? { baseUrl: main.baseUrl } : {}) } : undefined,
    reasoningEffort: wanted && (nearestLevel(wanted, modelReasoningLevels(main.id, own || main.model).levels) ?? 'none'),
  };
};
