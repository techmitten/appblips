import { useState, useEffect, useCallback, useRef } from 'react';
import { reportStorageError } from '../lib/desktop';
import {
  readProjectRows, writeProjectRows, localRowsToProjects
} from '../lib/projectsStorage';
import { migratePreviewStorage, clearPreviewStorage } from '../lib/previewStorage';
import { migrateChatSessions } from '../lib/chatSessions';
import { clearStartFresh, isStartFresh, safeStorage } from '../lib/config';
import { LANDING_PAGE, versionFiles } from '../lib/pages';
import { isRetiredProject, normalizeStudioMode } from '../lib/constants';
import { blobBytes, deleteBlobs, putBlobs } from '../lib/blobStore';
import { orphanedDocumentHashes } from '../lib/document/cleanup';
import { normalizeGallery } from '../lib/galleryImages';
import { normalizeSeoProfile } from '../lib/seo';
import { normalizeChatUsage } from '../lib/tokenUsage';
import { parseDraftId, parseRemixUrl } from '../lib/remix';
import { logError, logWarn } from '../lib/errorLog';

// Project persistence: the saved-apps list, load/save/rename/delete, the
// auto-save-name debounce, and the resume-last-project effect. AppBlips is
// single-user: rows live in IndexedDB in the browser, or on disk in the desktop app
// (projectsStorage.js routes to lib/desktop.js there).
//
// The workspace state itself (versions, currentVersionIndex, projectName, …)
// stays in App because the generation flow owns it; this hook reads it via the
// `workspace` param and writes it back through the passed setters, which are
// all stable React state setters.
export default function useProjects({ workspace }) {
  const {
    versions, currentVersionIndex, chatContextStartIndex, currentChatSessionId, projectName, currentProjectId, studioMode, singleFileProject, galleryImages, seoProfile, chatUsageRef,
    setProjectName, setVersions, setCurrentVersionIndex, setChatContextStartIndex, setCurrentChatSessionId, setStudioMode, setSingleFileProject, setGalleryImages, setSeoProfile, setChatUsage,
    setFiles, setActivePage, setCurrentProjectId, setHasSentFirstPrompt,
    setIsResumingProject, clearStreamingState, setAgentSession, setDocumentSession,
  } = workspace;

  // Agent chats (studioMode 'agent', components/AgentWorkspace.jsx) have no
  // build versions: their row holds the conversation in `data.agent`
  // ({ items, messages }), and opening one reopens the Agent workspace.
  const openAgentChat = useCallback((projectId, agent) => {
    setAgentSession?.({ key: `${projectId}:${Date.now()}`, projectId, saved: agent || { items: [], messages: [] } });
  }, [setAgentSession]);

  // Document projects (studioMode 'document', components/document/) keep
  // theirs in `data.document`: the PDFs' hashes and the list of edits.
  const openSession = useCallback((projectId, data) => {
    if (data.studioMode === 'agent') openAgentChat(projectId, data.agent);
    else setAgentSession?.(null);
    setDocumentSession?.(data.studioMode === 'document' ? { key: `${projectId}:${Date.now()}`, projectId, saved: data.document || null } : null);
  }, [openAgentChat, setAgentSession, setDocumentSession]);

  // Adopting a project (load or save) cancels a pending start-fresh marker:
  // once a project is anchored, the next reload should come back to it.
  const rememberProjectId = (id) => {
    clearStartFresh();
    safeStorage('local')?.setItem('orion-current-project-id', id);
  };

  // Read at save time: a build saves through the saveProject it started
  // with, and images added meanwhile must not be dropped from the row.
  const galleryRef = useRef(galleryImages);
  galleryRef.current = galleryImages;
  // Same for the SEO answers (lib/seo.js): saving the form must survive a
  // build that started before it.
  const seoRef = useRef(seoProfile);
  seoRef.current = seoProfile;

  const [myProjects, setMyProjects] = useState([]);
  const [isProjectsListOpen, setIsProjectsListOpen] = useState(false);

  const loadUserProjects = useCallback(async () => {
    const projects = localRowsToProjects(readProjectRows());
    setMyProjects(projects);
    return projects;
  }, []);

  const loadProjectById = useCallback(async (projectId) => {
    try {
      const row = readProjectRows().find(r => r.id === projectId);
      if (!row) {
        safeStorage('local')?.removeItem('orion-current-project-id');
        return;
      }

      const projectData = row.data || {};
      if (isRetiredProject(projectData)) {
        safeStorage('local')?.removeItem('orion-current-project-id');
        return;
      }
      // Upgrade legacy rows (no per-version session ids) to the grouped
      // chat-session model using the old single cutoff.
      const migrated = migrateChatSessions(
        projectData.versions || [], projectData.chatContextStartIndex, projectData.currentChatSessionId
      );

      clearStreamingState();
      setProjectName(row.name || 'Untitled App');
      setVersions(migrated.versions);
      setCurrentVersionIndex(projectData.currentVersionIndex ?? -1);
      setChatContextStartIndex(Math.min(projectData.chatContextStartIndex ?? 0, migrated.versions.length));
      setCurrentChatSessionId(migrated.currentChatSessionId);
      setStudioMode(normalizeStudioMode(projectData.studioMode));
      setSingleFileProject(projectData.singleFile === true);
      openSession(projectId, projectData);
      // The bytes load in the background (useImageGallery); a backup restored
      // elsewhere has the list but not the images.
      setGalleryImages(normalizeGallery(projectData.images));
      setSeoProfile(normalizeSeoProfile(projectData.seo));
      setChatUsage(normalizeChatUsage(projectData.chatUsage));
      const currentVersion = migrated.versions[projectData.currentVersionIndex];
      if (currentVersion) {
        setFiles(versionFiles(currentVersion));
        setActivePage(LANDING_PAGE);
      }
      setCurrentProjectId(projectId);
      setHasSentFirstPrompt(Boolean(projectData.versions?.length));
      rememberProjectId(projectId);
    } catch (err) {
      logError(`Could not load project ${projectId}`, err);
    }
  }, [clearStreamingState, setProjectName, setVersions, setCurrentVersionIndex, setChatContextStartIndex, setCurrentChatSessionId, setStudioMode, setSingleFileProject, setGalleryImages, setSeoProfile, setChatUsage, setFiles, setActivePage, setCurrentProjectId, setHasSentFirstPrompt, openSession]);

  const saveProject = useCallback(async (params = {}) => {
    const {
      versionsToSave = versions,
      indexToSave = currentVersionIndex,
      nameToSave = projectName,
      idToSave = currentProjectId,
      chatContextStartToSave = chatContextStartIndex,
      sessionIdToSave = currentChatSessionId,
      studioModeToSave = studioMode,
      singleFileToSave = singleFileProject,
      imagesToSave = galleryRef.current,
      seoToSave = seoRef.current,
      // Tokens used per chat session (lib/tokenUsage.js), read at save time
      // like the gallery: a turn adds to it just before saving.
      chatUsageToSave = chatUsageRef?.current
    } = params;

    if (!versionsToSave.length && !params.force) return;

    const projectId = idToSave || currentProjectId || Date.now().toString();

    const mode = normalizeStudioMode(studioModeToSave);
    const writeRow = (savedVersions) => {
      const projectData = {
        versions: savedVersions,
        currentVersionIndex: indexToSave,
        chatContextStartIndex: Math.min(chatContextStartToSave ?? 0, versionsToSave.length),
        currentChatSessionId: sessionIdToSave ?? null,
        studioMode: mode,
      };
      if (singleFileToSave && mode !== 'agent') projectData.singleFile = true;
      if (imagesToSave?.length) projectData.images = imagesToSave;
      if (seoToSave) projectData.seo = seoToSave;
      if (chatUsageToSave && Object.keys(chatUsageToSave).length) projectData.chatUsage = chatUsageToSave;

      const rows = readProjectRows();
      const existingIndex = rows.findIndex(r => r.id === projectId);
      const row = {
        id: projectId,
        name: nameToSave,
        data: projectData,
        updatedAt: new Date().toISOString()
      };

      if (existingIndex >= 0) {
        rows[existingIndex] = row;
      } else {
        rows.push(row);
      }
      writeProjectRows(rows);
    };

    try {
      writeRow(versionsToSave);
      // Gallery images uploaded before the project had an id are only in
      // memory until now; putBlobs skips the ones already stored. The row
      // is written first so a save stays synchronous for its callers.
      const imageBytes = new Map((imagesToSave || []).map((image) => [image.hash, blobBytes(image.hash)]).filter(([, bytes]) => bytes));
      if (imageBytes.size) putBlobs(projectId, imageBytes).catch((err) => logError(`Could not store the images of project ${projectId}`, err));

      if (!currentProjectId || currentProjectId !== projectId) {
        migratePreviewStorage(currentProjectId || 'draft', projectId);
        setCurrentProjectId(projectId);
        rememberProjectId(projectId);
      }
      loadUserProjects();
    } catch (err) {
      logError(`Could not save project ${projectId}`, err);
      // Where projects fall back to localStorage (no IndexedDB), every
      // project is written at once, so a full store loses the whole save:
      // say so, instead of the work quietly vanishing on the next reload.
      // (IndexedDB and disk saves report their own failures, desktop.js.)
      const full = err?.name === 'QuotaExceededError' || /quota|exceeded/i.test(String(err?.message || ''));
      reportStorageError(full
        ? 'This project could not be saved: the browser\'s storage for AppBlips is full. Export your projects from Settings → Data, delete some, and try again.'
        : `This project could not be saved: ${err?.message || err}. Export it from Settings → Data before leaving the page.`);
    }
  }, [versions, currentVersionIndex, projectName, currentProjectId, studioMode, singleFileProject, chatContextStartIndex, currentChatSessionId, chatUsageRef, loadUserProjects, setCurrentProjectId]);

  // Saves an Agent chat ({ agent: { items, messages } } from AgentWorkspace)
  // or a Document project ({ document } from DocumentWorkspace) as a project
  // row. -> the project id. Adopts it as the open project, like saveProject,
  // so a reload comes back to it. `adopt` false: the workspace is closing.
  const saveSession = useCallback(({ id, name, studioMode: mode, content, adopt = true }) => {
    const projectId = id || Date.now().toString();
    try {
      const rows = readProjectRows();
      const row = {
        id: projectId,
        name,
        data: { versions: [], currentVersionIndex: -1, studioMode: mode, ...content },
        updatedAt: new Date().toISOString(),
      };
      const index = rows.findIndex((r) => r.id === projectId);
      if (index >= 0) rows[index] = { ...row, name: rows[index].name || name };
      // Deleted while a last save was on its way: it stays deleted.
      else if (!adopt) return projectId;
      else rows.push(row);
      writeProjectRows(rows);
      if (adopt) {
        if (currentProjectId !== projectId) setCurrentProjectId(projectId);
        rememberProjectId(projectId);
      }
      loadUserProjects();
    } catch (err) {
      logError(`Could not save ${mode} project ${projectId}`, err);
      const full = err?.name === 'QuotaExceededError' || /quota|exceeded/i.test(String(err?.message || ''));
      reportStorageError(full
        ? `This ${mode === 'agent' ? 'chat' : 'document'} could not be saved: the browser's storage for AppBlips is full. Delete some projects and try again.`
        : `This ${mode === 'agent' ? 'chat' : 'document'} could not be saved: ${err?.message || err}.`);
    }
    return projectId;
  }, [currentProjectId, loadUserProjects, setCurrentProjectId]);

  // Writes only the token ledger into the saved row, for a turn that ended
  // without a new version (failed or cancelled). Saving the whole workspace
  // there could write back versions a newer run has since replaced.
  const saveChatUsage = useCallback((projectId, ledger) => {
    if (!projectId) return;
    try {
      const rows = readProjectRows();
      const index = rows.findIndex((r) => r.id === projectId);
      if (index < 0) return;
      rows[index] = { ...rows[index], data: { ...(rows[index].data || {}), chatUsage: ledger } };
      writeProjectRows(rows);
    } catch (err) {
      logWarn(`Could not save the token counts of project ${projectId}`, err);
    }
  }, []);

  // --- Auto-save Name Changes ---
  useEffect(() => {
    if (!currentProjectId) return;

    const timeoutId = setTimeout(() => {
      // Only save if name actually changed from what we have in the list
      const currentProjData = myProjects.find(p => p.id === currentProjectId);
      if (currentProjData && currentProjData.name === projectName) return;

      saveProject({ nameToSave: projectName });
    }, 2000);

    return () => clearTimeout(timeoutId);
  }, [projectName, currentProjectId, myProjects, saveProject]);

  // --- Data Persistence (resume last project) ---
  // Runs once on mount and reloads the saved-apps list, then reopens the
  // project the user last had open. Respects any currently-open project by only
  // auto-resuming when nothing is open.
  useEffect(() => {
    const fetchAndResume = async () => {
      try {
        const projects = await loadUserProjects();

        // Start-fresh marker: the user confirmed leaving the previous project
        // (New App / Exit / workspace reset) and hasn't adopted another one
        // since, so land on the home page instead of resurrecting that
        // project. Stays set until a project is adopted or they go back, so
        // reloads keep showing the home page for the whole new-app flow.
        const startFresh = isStartFresh();
        const hasRemixParam = typeof window !== 'undefined' && Boolean(parseRemixUrl(window.location.search) || parseDraftId(window.location.search));

        if (!currentProjectId && !startFresh && !hasRemixParam) {
          const lastProjectId = safeStorage('local')?.getItem('orion-current-project-id') ?? null;
          const idToLoad = (lastProjectId && projects.some((p) => p.id === lastProjectId))
            ? lastProjectId
            : null;
          if (idToLoad) {
            await loadProjectById(idToLoad);
          } else if (lastProjectId) {
            safeStorage('local')?.removeItem('orion-current-project-id');
          }
        }
      } finally {
        setIsResumingProject(false);
      }
    };

    fetchAndResume();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Loading a project straight from the saved-apps list.
  const loadProject = async (project) => {
    if (isRetiredProject(project)) return;
    clearStreamingState();
    setCurrentProjectId(project.id);
    setProjectName(project.name);
    const migrated = migrateChatSessions(
      project.versions || [], project.chatContextStartIndex, project.currentChatSessionId
    );
    setVersions(migrated.versions);
    setCurrentVersionIndex(project.currentVersionIndex);
    setChatContextStartIndex(Math.min(project.chatContextStartIndex ?? 0, migrated.versions.length));
    setCurrentChatSessionId(migrated.currentChatSessionId);
    setStudioMode(normalizeStudioMode(project.studioMode));
    setSingleFileProject(project.singleFile === true);
    openSession(project.id, project);
    // As in loadProjectById: the gallery is per project, and the next save
    // writes whatever is loaded here into this project.
    setGalleryImages(normalizeGallery(project.images));
    setSeoProfile(normalizeSeoProfile(project.seo));
    setChatUsage(normalizeChatUsage(project.chatUsage));
    if (migrated.versions && migrated.versions[project.currentVersionIndex]) {
      setFiles(versionFiles(migrated.versions[project.currentVersionIndex]));
      setActivePage(LANDING_PAGE);
    } else {
      setFiles({});
      setActivePage(LANDING_PAGE);
    }
    setIsProjectsListOpen(false);
    setHasSentFirstPrompt(Boolean(project.versions?.length));
    rememberProjectId(project.id);
  };

  // Rename/delete return success booleans so the list modal can settle its own
  // inline editing / confirmation UI.
  const renameProject = async (project, trimmedName) => {
    try {
      const rows = readProjectRows();
      const idx = rows.findIndex(r => r.id === project.id);
      if (idx >= 0) {
        rows[idx] = { ...rows[idx], name: trimmedName, updatedAt: new Date().toISOString() };
        writeProjectRows(rows);
      }

      setMyProjects(prev => prev.map((p) => (
        p.id === project.id
          ? { ...p, name: trimmedName }
          : p
      )));

      if (currentProjectId === project.id) {
        setProjectName(trimmedName);
      }

      loadUserProjects();
      return true;
    } catch (err) {
      logError(`Could not rename project ${project.id}`, err);
      return false;
    }
  };

  // Images and code stay behind in the browser's store as before, but a
  // deleted Document project's PDFs are often private, so they go too.
  const releaseDocuments = (removed, remaining) => {
    const hashes = orphanedDocumentHashes(removed, remaining);
    if (hashes.length) deleteBlobs(hashes).catch((err) => logError('Could not delete the files of a deleted document', err));
  };

  const deleteProject = async (project) => {
    try {
      const projectId = project.id;
      const rows = readProjectRows();
      const remaining = rows.filter(r => r.id !== projectId);
      writeProjectRows(remaining);
      releaseDocuments(rows.filter(r => r.id === projectId), remaining);

      clearPreviewStorage(projectId);
      setMyProjects(prev => prev.filter((p) => p.id !== projectId));
      loadUserProjects();
      return true;
    } catch (err) {
      logError(`Could not delete project ${project.id}`, err);
      return false;
    }
  };

  // Wipes every saved project. Reads the store fresh rather than trusting the
  // possibly-stale list state. Continues past individual failures; returns true
  // only if all were removed.
  const deleteAllProjects = async () => {
    try {
      const projects = localRowsToProjects(readProjectRows());
      let allOk = true;
      for (const project of projects) {
        try {
          clearPreviewStorage(project.id);
        } catch (err) {
          allOk = false;
          logError(`Could not clear preview storage of project ${project.id}`, err);
        }
      }
      const removed = readProjectRows();
      writeProjectRows([]);
      releaseDocuments(removed, []);
      await loadUserProjects();
      return allOk;
    } catch (err) {
      logError('Could not delete all projects', err);
      return false;
    }
  };

  return {
    myProjects,
    isProjectsListOpen,
    setIsProjectsListOpen,
    loadUserProjects,
    loadProject,
    saveProject,
    saveSession,
    saveChatUsage,
    renameProject,
    deleteProject,
    deleteAllProjects,
  };
}
