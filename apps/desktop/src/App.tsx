import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useSable } from "./state/useSable";
import { Titlebar } from "./components/Titlebar";
import { LeftNav, type View } from "./components/LeftNav";
import { RightCore } from "./components/RightCore";
import { PermissionPrompt } from "./components/PermissionPrompt";
import { SelfModApproval } from "./components/SelfModApproval";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { CommandPalette, type PaletteCommand } from "./components/CommandPalette";
import { Toasts } from "./components/Toasts";
import { ProfilesModal } from "./components/ProfilesModal";
import { SableMark } from "./components/icons";
import { InitializationView } from "./views/InitializationView";
import { HomeView } from "./views/HomeView";
import { SessionView } from "./views/SessionView";
import { Composer } from "./components/Composer";
import { SessionsView } from "./views/SessionsView";
import { TasksView } from "./views/TasksView";
import { AgentsView } from "./views/AgentsView";
import { ToolsView } from "./views/ToolsView";
import { SkillsView } from "./views/SkillsView";
import { SystemView } from "./views/SystemView";
import { TerminalView } from "./views/TerminalView";
import { ResearchView } from "./views/ResearchView";
import { PatchNotesView, patchNotesUnread as computePatchUnread } from "./views/PatchNotesView";

export function App() {
  const s = useSable();
  const [view, setView] = useState<View>("home");
  const [patchNotesUnread, setPatchNotesUnread] = useState(computePatchUnread());
  useEffect(() => {
    const on = () => setPatchNotesUnread(computePatchUnread());
    window.addEventListener("sable:patchNotesSeen", on);
    return () => window.removeEventListener("sable:patchNotesSeen", on);
  }, []);
  const [showCeremony, setShowCeremony] = useState(false);
  const [profilesOpen, setProfilesOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Collapsible sidebars — fullscreen just Sable when both are hidden.
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);

  // Ctrl/Cmd+K toggles the command palette.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Show the first-run ceremony until the user finishes it (initialized flips
  // true mid-ceremony, so we keep it up via local state until they enter).
  useEffect(() => {
    if (s.initialized === false) setShowCeremony(true);
  }, [s.initialized]);

  const openSession = useCallback(
    (id: string) => {
      void s.openConversation(id);
      setView("chats");
    },
    [s],
  );

  // Start a chat by SENDING the first message — never on open/typing. Creates the
  // conversation record only here, then transitions into the active workspace.
  const startChat = useCallback(async (text: string) => {
    const conv = await s.newConversation();
    setView("chats");
    await s.send(text, conv.id);
  }, [s]);

  // "New chat" affordance from inside a conversation: go to the Chats composer, no draft.
  const newSession = useCallback(() => {
    s.clearActiveConversation?.();
    setView("sessions");
  }, [s]);

  // Navigate. Opening Chats NEVER creates a conversation record.
  const navigate = useCallback((v: View) => setView(v), []);

  // Talk to Sable from any tab — ensure a conversation, jump to Chats, send.
  const [cmdDraft, setCmdDraft] = useState("");
  const sendFromAnywhere = useCallback(
    async (text: string) => {
      let id = s.activeId;
      if (!id) id = (await s.newConversation()).id;
      setView("chats");
      await s.send(text, id);
    },
    [s],
  );

  const active = s.conversations.find((c) => c.id === s.activeId);

  const paletteCommands: PaletteCommand[] = [
    { id: "new", title: "New Session", keywords: ["chat", "conversation"], run: () => void newSession() },
    { id: "home", title: "Go to Home", keywords: ["start"], run: () => setView("home") },
    { id: "sessions", title: "Go to Sessions", keywords: ["conversations", "history", "search"], run: () => setView("sessions") },
    { id: "tasks", title: "Go to Tasks", keywords: ["scheduled"], run: () => setView("tasks") },
    { id: "agents", title: "Go to Agents", run: () => setView("agents") },
    { id: "tools", title: "Go to Tools", run: () => setView("tools") },
    { id: "skills", title: "Go to Skills", run: () => setView("skills") },
    { id: "system", title: "Go to System", keywords: ["settings", "config", "knowledge", "metrics"], run: () => setView("system") },
    { id: "voice", title: "Toggle Voice", keywords: ["mic", "speak", "listen"], run: () => s.toggleVoice() },
    { id: "profiles", title: "Switch Profile", keywords: ["user", "account"], run: () => setProfilesOpen(true) },
    { id: "export", title: "Export My Data", keywords: ["download", "backup", "json"], run: () => void s.exportAllData() },
  ];

  let content: ReactNode;
  if (!s.ready) {
    content = (
      <div className="boot">
        <div className="boot-inner">
          <span style={{ color: "var(--crimson)" }}>
            <SableMark size={46} />
          </span>
          <span className="lab">Initializing Sable</span>
        </div>
      </div>
    );
  } else if (showCeremony) {
    content = (
      <InitializationView
        onComplete={s.completeInit}
        onRestore={s.restoreIdentity}
        onEnter={() => setShowCeremony(false)}
      />
    );
  } else {
    content = (
    <div className={`shell${leftCollapsed ? " no-left" : ""}${rightCollapsed ? " no-right" : ""}`}>
      <button
        className="rail-toggle left"
        onClick={() => setLeftCollapsed((v) => !v)}
        title={leftCollapsed ? "Show sidebar" : "Hide sidebar"}
        aria-label={leftCollapsed ? "Show left sidebar" : "Hide left sidebar"}
      >
        {leftCollapsed ? "›" : "‹"}
      </button>
      <button
        className="rail-toggle right"
        onClick={() => setRightCollapsed((v) => !v)}
        title={rightCollapsed ? "Show panel" : "Hide panel"}
        aria-label={rightCollapsed ? "Show right panel" : "Hide right panel"}
      >
        {rightCollapsed ? "‹" : "›"}
      </button>
      <LeftNav
        view={view}
        activeName={s.activeProfile?.displayName ?? s.ownerName}
        activeRole={s.activeProfile?.isOwner ? "Owner" : "User"}
        onOpenProfiles={() => setProfilesOpen(true)}
        status={s.status}
        isOwner={s.activeProfile?.isOwner ?? false}
        patchNotesUnread={patchNotesUnread}
        onNavigate={navigate}
      />

      <main className="work">
        <ErrorBoundary variant="inline" resetKey={view}>
        {view === "home" && (
          <HomeView
            speaking={s.speaking}
            voiceMode={s.voiceMode}
            voiceError={s.voiceError}
          />
        )}
        {(view === "session" || view === "chats") && (
          <SessionView
            conversation={active}
            messages={s.messages}
            streaming={s.streaming}
            sending={s.sending}
            status={s.status}
            onSend={s.send}
            onDelete={s.deleteConversation}
            onExit={newSession}
            onCaptureScreen={s.native ? s.captureScreen : undefined}
            onCaptureCamera={s.captureCamera}
            screenAttached={s.pendingImage}
            onClearScreen={s.clearPendingImage}
          />
        )}
        {view === "sessions" && (
          <SessionsView
            conversations={s.conversations}
            onOpen={openSession}
            onStart={startChat}
            onDelete={s.deleteConversation}
            onSearch={s.searchConversations}
          />
        )}
        {view === "terminal" && (s.activeProfile?.isOwner ?? false) && (
          <TerminalView lines={s.terminalLog} onClear={s.clearTerminal} />
        )}
        {view === "research" && (s.activeProfile?.isOwner ?? false) && (
          <ResearchView
            available={s.researchAvailable}
            online={s.researchOnline}
            missions={s.researchMissions}
            reports={s.researchReports}
            vault={s.vaultCounts}
            busy={s.researchBusy}
            autonomous={s.researchAutonomous}
            active={s.activeResearch}
            status={s.researchStatus}
            proposals={s.researchProposals}
            flow={s.researchFlow}
            contradictions={s.researchContradictions}
            interests={s.researchInterests}
            graph={s.researchGraph}
            mind={s.researchMind}
            revisionNotices={s.revisionNotices}
            onDismissRevision={s.dismissRevisionNotice}
            onPromoteUnderstanding={s.promoteUnderstanding}
            onRepairGraph={s.repairKnowledgeGraph}
            onSetInterests={s.setResearchInterests}
            onSetAutonomous={s.setResearchAutonomous}
            onDispatch={s.dispatchResearch}
            onPropose={s.proposeImprovement}
            onProposalStatus={s.setProposalStatus}
          />
        )}
        {view === "tasks" && <TasksView scheduled={s.scheduledTasks} onRemove={s.removeScheduled} />}
        {view === "patchnotes" && <PatchNotesView />}
        {view === "agents" && <AgentsView agents={s.agents} />}
        {view === "tools" && <ToolsView tools={s.tools} />}
        {view === "skills" && <SkillsView skills={s.skills} />}
        {view === "system" && (
          <SystemView
            status={s.status}
            native={s.native}
            autonomy={s.autonomy}
            identity={s.identity}
            memoriesCount={s.status?.memory.facts ?? 0}
            publicBio={s.publicBio}
            onSaveBio={s.savePublicBio}
            onProvider={s.setProvider}
            onConfigure={s.configureProvider}
            onVerifyOwner={s.verifyOwner}
            onRecoverOwner={s.recoverOwner}
            onBackupIdentity={s.backupIdentity}
            onBackupAll={s.backupAll}
            software={s.software}
            onCheckUpdates={s.checkUpdates}
            onLock={s.lockOwner}
            selfModEnabled={s.selfModEnabled}
            onToggleSelfMod={s.toggleSelfMod}
            selfModLog={s.selfModLog}
            sentinelStatus={s.sentinelStatus}
            sentinelAvailable={s.sentinelAvailable}
            onToggleSentinel={s.toggleSentinel}
            autoRepairEnabled={s.autoRepairEnabled}
            onToggleAutoRepair={s.toggleAutoRepair}
            knowledgeAvailable={s.knowledgeAvailable}
            knowledgeDocs={s.knowledgeDocs}
            onIngestDocument={s.ingestDocument}
            onRemoveDocument={s.removeDocument}
            metrics={s.metrics}
            onExportData={s.exportAllData}
            health={s.health}
            onExportDiagnostics={s.exportDiagnostics}
            voiceEngine={s.voiceEngine}
            voiceProfiles={s.voiceProfiles}
            onSetVoiceProfile={s.setVoiceProfile}
            onPreviewVoice={s.previewVoice}
            voiceDiag={s.voiceDiag}
            wakeWord={s.wakeWord}
            onSetWakeWord={s.setWakeWord}
            perceptionConfig={s.perceptionConfig}
            onSetPerceptionConfig={s.setPerceptionConfig}
            flushedConversations={s.flushedConversations}
            onFlushChats={s.flushChats}
            onRestoreChat={s.restoreChat}
            onRestoreAllChats={s.restoreAllChats}
            eyesState={s.eyesState}
            onSetEyesMode={s.setEyesMode}
            deviceLists={s.deviceLists}
            deviceSel={s.deviceSel}
            onSetDevice={s.setDevice}
          />
        )}
        </ErrorBoundary>

        {/* Talk to Sable from any tab — Home is voice-only, Chats/Sessions have their own input. */}
        {view !== "home" && view !== "chats" && view !== "session" && view !== "sessions" && view !== "terminal" && (
          <div className="work-cmdbar">
            <Composer
              value={cmdDraft}
              onValue={setCmdDraft}
              onSubmit={(t) => {
                void sendFromAnywhere(t);
                setCmdDraft("");
              }}
              placeholder="Talk to Sable from anywhere…"
            />
          </div>
        )}
      </main>

      <RightCore
        status={s.status}
        activity={s.activity}
        tasksActive={s.tasks.filter((t) => t.status === "running").length}
      />

      {s.pendingPermission && (
        <PermissionPrompt pending={s.pendingPermission} onDecide={s.resolvePermission} />
      )}

      {s.pendingSelfMod && (
        <SelfModApproval pending={s.pendingSelfMod} onDecide={s.resolveSelfMod} />
      )}

      {profilesOpen && (
        <ProfilesModal
          profiles={s.profiles}
          active={s.activeProfile}
          identity={s.identity}
          onSwitch={s.switchProfile}
          onCreate={s.createProfile}
          onRemove={s.removeProfile}
          onVerifyOwner={s.verifyOwner}
          onClose={() => setProfilesOpen(false)}
        />
      )}
    </div>
    );
  }

  return (
    <div className="app-frame">
      <Titlebar
        speaking={s.speaking}
        voiceMode={s.voiceMode}
        voiceAvailable={s.ttsAvailable || s.sttAvailable}
        voiceStatus={s.voiceStatus}
        onToggleVoice={s.toggleVoice}
        unreadNotifications={s.unreadNotifications}
        notifications={s.notifications}
        onNotificationsSeen={s.markNotificationsSeen}
        eyesActive={s.eyesState.cameraActive}
        eyesMode={s.eyesState.mode}
        onToggleEyes={() => s.setEyesMode(s.eyesState.cameraActive ? "off" : "conversation")}
      />
      <div className="app-body">{content}</div>
      {paletteOpen && <CommandPalette commands={paletteCommands} onClose={() => setPaletteOpen(false)} />}
      <Toasts toasts={s.toasts} onDismiss={s.dismissToast} />
    </div>
  );
}
