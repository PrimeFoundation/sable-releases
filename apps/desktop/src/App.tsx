import { useState } from "react";
import { useSable } from "./state/useSable";
import { Sidebar } from "./components/Sidebar";
import { Workspace } from "./components/Workspace";
import { SystemPanel } from "./components/SystemPanel";
import { SettingsModal } from "./components/SettingsModal";

export function App() {
  const sable = useSable();
  const [settingsOpen, setSettingsOpen] = useState(false);

  if (!sable.ready) {
    return (
      <div className="boot">
        <div className="boot-mark" />
      </div>
    );
  }

  const activeConversation = sable.conversations.find((c) => c.id === sable.activeId);

  return (
    <div className="shell">
      <Sidebar
        conversations={sable.conversations}
        activeId={sable.activeId}
        status={sable.status}
        onNew={sable.newConversation}
        onOpen={sable.openConversation}
        onDelete={sable.deleteConversation}
        onSettings={() => setSettingsOpen(true)}
      />

      <Workspace
        conversation={activeConversation}
        messages={sable.messages}
        status={sable.status}
        sending={sable.sending}
        streaming={sable.streaming}
        onSend={sable.send}
      />

      <SystemPanel status={sable.status} activity={sable.activity} native={sable.native} />

      {settingsOpen && (
        <SettingsModal
          status={sable.status}
          native={sable.native}
          memories={sable.memories}
          onProvider={sable.setProvider}
          onConfigure={sable.configureProvider}
          onForget={sable.forgetMemory}
          onClear={sable.clearMemories}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
