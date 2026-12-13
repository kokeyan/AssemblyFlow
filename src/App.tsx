import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  FolderOpen,
  Plus,
  Search,
  Settings,
  Layers,
  X,
  Copy,
  Trash2,
} from "lucide-react";
import { Workspace } from "./components/Workspace";
import { createTranslator, LanguageCode } from "./i18n";
import "./App.css";
import { getVersion } from "@tauri-apps/api/app";

interface ProjectConfig {
  projectName: string;
  projectId: string;
  mcVersion: string;
  modLoader: string;
}

interface AppSettings {
  theme: "dark" | "light" | "midnight";
  language: LanguageCode;
}

function resolveUniqueProject(
  baseName: string,
  baseId: string,
  existing: ProjectConfig[]
): { name: string; id: string } {
  const cleanName = baseName.trim() || "untitled";
  const cleanId =
    baseId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "_") || "untitled";

  const hasConflict = (n: string, i: string) =>
    existing.some(
      (p) =>
        p.projectName.toLowerCase() === n.toLowerCase() ||
        p.projectId.toLowerCase() === i.toLowerCase()
    );

  if (!hasConflict(cleanName, cleanId)) {
    return { name: cleanName, id: cleanId };
  }

  let counter = 1;
  while (true) {
    const candidateName = `${cleanName}-${counter}`;
    const candidateId = `${cleanId}-${counter}`;
    if (!hasConflict(candidateName, candidateId)) {
      return { name: candidateName, id: candidateId };
    }
    counter++;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<"projects" | "settings">("projects");
  const [projects, setProjects] = useState<ProjectConfig[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);

  const [settings, setSettings] = useState<AppSettings>({
    theme: "dark",
    language: "ja_jp",
  });

  const t = useMemo(() => createTranslator(settings.language), [settings.language]);

  const [projectName, setProjectName] = useState("untitled");
  const [projectId, setProjectId] = useState("untitled");
  const [mcVersion, setMcVersion] = useState("1.20.1");
  const [modLoader, setModLoader] = useState("Forge");

  const [appVersion, setAppVersion] = useState("0.1.0");

  useEffect(() => {
    getVersion().then(setAppVersion).catch(() => {});
  }, []);

  const [syncProgress, setSyncProgress] = useState<{
    stepIndex: number;
    totalSteps: number;
    label: string;
    targetProjectId: string;
  } | null>(null);
  const cancelSyncRef = useRef<boolean>(false);

  const [currentProject, setCurrentProject] = useState<ProjectConfig | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    refreshProjects();
    invoke<AppSettings>("load_app_settings")
      .then((s) => {
        const normalizedLang: LanguageCode =
          s.language === "en_us" || (s.language as string) === "en" ? "en_us" : "ja_jp";
        const normalized: AppSettings = { ...s, language: normalizedLang };
        setSettings(normalized);
        document.documentElement.setAttribute("data-theme", normalized.theme);
        getCurrentWindow().setTitle(createTranslator(normalizedLang)("app.welcome_title"));
      })
      .catch(console.error);
  }, []);

  const updateSettings = async (next: AppSettings) => {
    setSettings(next);
    document.documentElement.setAttribute("data-theme", next.theme);
    await invoke("save_app_settings", { settings: next });
    if (!currentProject) {
      await getCurrentWindow().setTitle(createTranslator(next.language)("app.welcome_title"));
    }
  };

  const refreshProjects = async () => {
    try {
      const list = await invoke<ProjectConfig[]>("list_projects");
      setProjects(list);
      return list;
    } catch (e) {
      console.error(e);
      return [];
    }
  };

  const openNewProjectModal = () => {
    const unique = resolveUniqueProject("untitled", "untitled", projects);
    setProjectName(unique.name);
    setProjectId(unique.id);
    setIsNewModalOpen(true);
  };

  const handleOpenRoot = async () => {
    await invoke("open_root_folder");
  };

  const handleCreateProject = async () => {
    if (!projectName.trim() || !projectId.trim()) return;

    const unique = resolveUniqueProject(projectName, projectId, projects);
    const config: ProjectConfig = {
      projectName: unique.name,
      projectId: unique.id,
      mcVersion,
      modLoader,
    };

    setIsNewModalOpen(false);
    cancelSyncRef.current = false;

    const steps = [
      { key: "status", label: t("progress.step.connect") },
      { key: "registries", label: t("progress.step.registries") },
      { key: "recipe_types", label: t("progress.step.recipe_types") },
      { key: "recipes", label: t("progress.step.recipes") },
    ];

    try {
      await invoke("init_project_dir", { config });

      let syncError: string | null = null;
      for (let i = 0; i < steps.length; i++) {
        if (cancelSyncRef.current) {
          await invoke("delete_project", { projectId: config.projectId });
          setSyncProgress(null);
          await refreshProjects();
          return;
        }

        setSyncProgress({
          stepIndex: i + 1,
          totalSteps: steps.length,
          label: steps[i].label,
          targetProjectId: config.projectId,
        });

        try {
          await invoke("sync_bridge_step", {
            projectId: config.projectId,
            step: steps[i].key,
          });
        } catch (err) {
          syncError = String(err);
          break;
        }
      }

      if (cancelSyncRef.current) {
        await invoke("delete_project", { projectId: config.projectId });
        setSyncProgress(null);
        await refreshProjects();
        return;
      }

      setSyncProgress(null);
      await refreshProjects();
      await openWorkspace(config);

      if (syncError) {
        setToastMessage(syncError);
      }
    } catch (e) {
      setSyncProgress(null);
      setToastMessage(`Error: ${String(e)}`);
    }
  };

  const handleCancelSync = () => {
    cancelSyncRef.current = true;
    if (syncProgress) {
      setSyncProgress({
        ...syncProgress,
        label: t("progress.cancelling"),
      });
    }
  };

  const handleDuplicateProject = async (e: React.MouseEvent, proj: ProjectConfig) => {
    e.stopPropagation();
    const unique = resolveUniqueProject(proj.projectName, proj.projectId, projects);
    const newConfig: ProjectConfig = {
      ...proj,
      projectName: unique.name,
      projectId: unique.id,
    };
    try {
      await invoke("duplicate_project", {
        sourceId: proj.projectId,
        newConfig,
      });
      await refreshProjects();
    } catch (err) {
      alert(String(err));
    }
  };

  const handleDeleteProject = async (e: React.MouseEvent, proj: ProjectConfig) => {
    e.stopPropagation();
    if (!window.confirm(t("projects.delete_confirm", { name: proj.projectName }))) return;
    try {
      await invoke("delete_project", { projectId: proj.projectId });
      await refreshProjects();
    } catch (err) {
      alert(String(err));
    }
  };

  const openWorkspace = async (proj: ProjectConfig) => {
    setCurrentProject(proj);
    await getCurrentWindow().setTitle(proj.projectName);
  };

  const filteredProjects = projects.filter(
    (p) =>
      p.projectName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.projectId.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (currentProject) {
    return (
      <Workspace
        project={currentProject}
        language={settings.language}
        toastMessage={toastMessage}
        onDismissToast={() => setToastMessage(null)}
        onBackToWelcome={async () => {
          setCurrentProject(null);
          await refreshProjects();
          await getCurrentWindow().setTitle(t("app.welcome_title"));
        }}
      />
    );
  }

  return (
    <div className="welcome-container">
      <div className="welcome-sidebar">
        <div className="app-brand">
          <div className="app-icon">AF</div>
          <div>
            <div className="app-title">{t("app.title")}</div>
            <div className="app-version">v{appVersion}</div>
          </div>
        </div>

        <div
          className={`nav-item ${activeTab === "projects" ? "active" : ""}`}
          onClick={() => setActiveTab("projects")}
        >
          <Layers size={16} />
          <span>{t("nav.projects")}</span>
        </div>
        <div
          className={`nav-item ${activeTab === "settings" ? "active" : ""}`}
          onClick={() => setActiveTab("settings")}
        >
          <Settings size={16} />
          <span>{t("nav.settings")}</span>
        </div>
      </div>

      <div className="welcome-main">
        {activeTab === "projects" ? (
          <>
            <div className="toolbar">
              <div className="search-box">
                <Search size={15} color="var(--text-secondary)" />
                <input
                  placeholder={t("projects.search_placeholder")}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              <button className="btn btn-primary" onClick={openNewProjectModal}>
                <Plus size={15} />
                {t("projects.new")}
              </button>
              <button className="btn" onClick={handleOpenRoot}>
                <FolderOpen size={15} />
                {t("projects.open_root")}
              </button>
            </div>

            <div className="project-list">
              {filteredProjects.length === 0 ? (
                <div style={{ color: "var(--text-secondary)", fontSize: 13, padding: 20 }}>
                  {t("projects.empty")}
                </div>
              ) : (
                filteredProjects.map((proj) => (
                  <div
                    key={proj.projectId}
                    className="project-row"
                    style={{ justifyContent: "space-between" }}
                    onClick={() => openWorkspace(proj)}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                      <div className="project-badge">
                        {proj.projectName.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <div className="project-info-name">{proj.projectName}</div>
                        <div className="project-info-sub">
                          ID: {proj.projectId} ・ {proj.mcVersion} ({proj.modLoader})
                        </div>
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        className="btn"
                        style={{ padding: "4px 8px", fontSize: 11 }}
                        title={t("projects.duplicate")}
                        onClick={(e) => handleDuplicateProject(e, proj)}
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        className="btn"
                        style={{ padding: "4px 8px", fontSize: 11, color: "var(--danger-text)" }}
                        title={t("projects.delete")}
                        onClick={(e) => handleDeleteProject(e, proj)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        ) : (
          <div style={{ maxWidth: 480, display: "flex", flexDirection: "column", gap: 20 }}>
            <div
              style={{
                fontSize: 16,
                fontWeight: 600,
                paddingBottom: 10,
                borderBottom: "1px solid var(--border-color)",
              }}
            >
              {t("settings.header")}
            </div>

            <div className="form-row">
              <div className="form-label">{t("settings.theme")}</div>
              <select
                className="form-input"
                value={settings.theme}
                onChange={(e) =>
                  updateSettings({
                    ...settings,
                    theme: e.target.value as AppSettings["theme"],
                  })
                }
              >
                <option value="dark">Dark (IntelliJ New UI)</option>
                <option value="midnight">Midnight (OLED Black)</option>
                <option value="light">Light</option>
              </select>
            </div>

            <div className="form-row">
              <div className="form-label">{t("settings.language")}</div>
              <select
                className="form-input"
                value={settings.language}
                onChange={(e) =>
                  updateSettings({
                    ...settings,
                    language: e.target.value as LanguageCode,
                  })
                }
              >
                <option value="ja_jp">日本語 (ja_jp)</option>
                <option value="en_us">English (en_us)</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* 新規作成モーダル */}
      {isNewModalOpen && (
        <div className="modal-overlay">
          <div className="modal-window">
            <div className="modal-header">
              <span>{t("modal.new.title")}</span>
              <X
                size={16}
                style={{ cursor: "pointer" }}
                onClick={() => setIsNewModalOpen(false)}
              />
            </div>
            <div className="modal-body">
              <div className="form-row">
                <div className="form-label">{t("modal.new.name")}</div>
                <input
                  className="form-input"
                  value={projectName}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    setProjectName(nextName);
                    setProjectId(
                      nextName.toLowerCase().replace(/[^a-z0-9_-]/g, "_")
                    );
                  }}
                />
              </div>
              <div className="form-row">
                <div className="form-label">{t("modal.new.id")}</div>
                <input
                  className="form-input"
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                />
              </div>
              <div className="form-row">
                <div className="form-label">{t("modal.new.mc_version")}</div>
                <select
                  className="form-input"
                  value={mcVersion}
                  onChange={(e) => setMcVersion(e.target.value)}
                >
                  <option value="1.21.1">1.21.1</option>
                  <option value="1.20.1">1.20.1</option>
                  <option value="1.19.2">1.19.2</option>
                </select>
              </div>
              <div className="form-row">
                <div className="form-label">{t("modal.new.mod_loader")}</div>
                <div className="loader-group">
                  {["Forge", "NeoForge", "Fabric"].map((loader) => (
                    <button
                      key={loader}
                      type="button"
                      className={`loader-tab ${modLoader === loader ? "active" : ""}`}
                      onClick={() => setModLoader(loader)}
                    >
                      {loader}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn" onClick={() => setIsNewModalOpen(false)}>
                {t("common.cancel")}
              </button>
              <button className="btn btn-primary" onClick={handleCreateProject}>
                {t("common.create")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 同期進捗モーダル */}
      {syncProgress && (
        <div className="modal-overlay">
          <div className="modal-window" style={{ width: 460 }}>
            <div className="modal-header">
              <span>{t("progress.syncing_title")}</span>
            </div>
            <div className="modal-body" style={{ gap: 14 }}>
              <div style={{ fontSize: 13 }}>{syncProgress.label}</div>
              <div
                style={{
                  width: "100%",
                  height: 8,
                  backgroundColor: "var(--bg-input)",
                  borderRadius: 4,
                  overflow: "hidden",
                  border: "1px solid var(--border-color)",
                }}
              >
                <div
                  style={{
                    width: `${(syncProgress.stepIndex / syncProgress.totalSteps) * 100}%`,
                    height: "100%",
                    backgroundColor: "var(--accent-blue)",
                    transition: "width 0.25s ease",
                  }}
                />
              </div>
              <div style={{ fontSize: 11, color: "var(--text-secondary)", textAlign: "right" }}>
                Step {syncProgress.stepIndex} / {syncProgress.totalSteps}
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn" onClick={handleCancelSync}>
                {t("common.cancel")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
  
}