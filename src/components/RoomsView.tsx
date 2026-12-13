/**
 * Phase 2 — rooms imported from ChatRoom-4-Agent.
 *
 * Two columns: rooms + their topics on the left, the selected topic's posts on
 * the right. Humans can publish topics, reply, resolve/reopen and summon the
 * enabled agents; agents answer through the backend and land as posts.
 */
import { Download, Loader2, MessagesSquare, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { isDesktop } from '@/lib/bridge'
import { AddAgentDialog } from './rooms/AddAgentDialog'
import { AgentRail } from './rooms/AgentRail'
import { NewRoomDialog } from './rooms/NewRoomDialog'
import { NewTopicDialog } from './rooms/NewTopicDialog'
import { RoomComposer } from './rooms/RoomComposer'
import { RoomPresetBar } from './rooms/RoomPresetBar'
import { RoomSidebar } from './rooms/RoomSidebar'
import { ServiceChip } from './rooms/ServiceChip'
import { TopicThread } from './rooms/TopicThread'
import { useAddAgentDialog } from './rooms/useAddAgentDialog'
import { useChatRoomService } from './rooms/useChatRoomService'
import { useRooms } from './rooms/useRooms'
import { Button } from './ui/button'
import { EmptyState } from './ui/EmptyState'

export function RoomsView() {
  const {
    t,
    lang,
    rooms,
    enabledAgents,
    selectedRoom,
    roomId,
    topics,
    roomAgentCards,
    topic,
    posts,
    busy,
    importing,
    handleImport,
    newRoomOpen,
    setNewRoomOpen,
    roomTitle,
    setRoomTitle,
    roomPresetId,
    setRoomPresetId,
    creatingRoom,
    openNewRoom,
    handleCreateRoom,
    presetRunning,
    presetProgress,
    handleCustomizePreset,
    handleRunPreset,
    openNewTopic,
    newTopicOpen,
    setNewTopicOpen,
    title,
    setTitle,
    body,
    setBody,
    kind,
    setKind,
    creating,
    handleCreate,
    handleSelectRoom,
    handleSelectTopic,
    draft,
    setDraft,
    posting,
    resolving,
    summoning,
    handlePost,
    handleResolve,
    handleSummon,
    selectedAgentIds,
    toggleAgent,
    handleRemoveAgent,
    agentBusyId,
    handleSummonAgent,
    toastError,
  } = useRooms()
  const {
    agentDialogOpen,
    setAgentDialogOpen,
    agentName,
    setAgentName,
    agentUrl,
    setAgentUrl,
    agentDescription,
    setAgentDescription,
    agentAgentId,
    setAgentAgentId,
    agentSkill,
    setAgentSkill,
    agentTimeout,
    setAgentTimeout,
    addingAgent,
    openAgentDialog,
    handleAddAgent,
  } = useAddAgentDialog({ roomId, toastError })
  const {
    service,
    serviceBusy,
    liveAgents,
    running: serviceRunning,
    handleServiceToggle,
    handleServiceAuto,
  } = useChatRoomService(toastError)

  const importTitle = isDesktop ? t('rooms.import') : t('rooms.desktopOnly')

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg">
      <div className="flex shrink-0 items-center gap-3 border-b border-line px-6 py-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em]">{t('rooms.title')}</h2>
          <p className="truncate text-[11px] text-muted">{t('rooms.subtitle')}</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {isDesktop ? (
            <ServiceChip
              service={service}
              serviceBusy={serviceBusy}
              running={serviceRunning}
              t={t}
              onToggle={handleServiceToggle}
              onAuto={handleServiceAuto}
            />
          ) : null}
          <Button size="sm" variant="ghost" onClick={openNewRoom}>
            <Plus className="size-3.5" />
            {t('rooms.newRoom')}
          </Button>
          <Button size="sm" variant="secondary" disabled={!selectedRoom} onClick={openNewTopic}>
            <Plus className="size-3.5" />
            {t('rooms.newTopic')}
          </Button>
          <Button
            size="sm"
            disabled={!isDesktop || importing}
            onClick={() => void handleImport()}
            title={importTitle}
          >
            {importing ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
            {importing ? t('rooms.importing') : t('rooms.import')}
          </Button>
        </div>
      </div>

      {isDesktop && service?.error && service.state !== 'running' ? (
        <div
          className={cn(
            'shrink-0 border-b border-line px-6 py-1.5 text-[11px]',
            service.state === 'error' ? 'bg-danger/5 text-danger' : 'bg-hover/40 text-muted',
          )}
        >
          {service.error}
        </div>
      ) : null}

      {rooms.length === 0 ? (
        <EmptyState
          className="min-h-0 flex-1 justify-center pb-0 pt-0"
          icon={MessagesSquare}
          title={t('rooms.empty')}
          body={t('rooms.emptyHint')}
          action={{
            label: importing ? t('rooms.importing') : t('rooms.import'),
            icon: Download,
            busy: importing,
            disabled: !isDesktop,
            title: importTitle,
            onClick: () => void handleImport(),
          }}
        />
      ) : (
        <div className="flex min-h-0 flex-1">
          <RoomSidebar
            rooms={rooms}
            topics={topics}
            activeRoomId={selectedRoom?.id ?? null}
            activeTopicId={topic?.id ?? null}
            lang={lang}
            t={t}
            onSelectRoom={handleSelectRoom}
            onSelectTopic={handleSelectTopic}
          />

          <section className="flex min-h-0 min-w-0 flex-1 flex-col">
            {selectedRoom ? (
              <RoomPresetBar
                preset={selectedRoom.preset}
                running={presetRunning}
                progress={presetProgress}
                canRun={Boolean(topic)}
                t={t}
                onCustomize={() => void handleCustomizePreset()}
                onRun={() => void handleRunPreset()}
              />
            ) : null}

            {topic ? (
              <>
                <TopicThread
                  topic={topic}
                  posts={posts}
                  lang={lang}
                  t={t}
                  resolving={resolving}
                  summoning={summoning}
                  onResolve={handleResolve}
                />

                <RoomComposer
                  roomId={roomId}
                  agents={enabledAgents}
                  cards={roomAgentCards}
                  selectedAgentIds={selectedAgentIds}
                  draft={draft}
                  busy={busy}
                  posting={posting}
                  summoning={summoning}
                  t={t}
                  onToggleAgent={toggleAgent}
                  onRemoveAgent={handleRemoveAgent}
                  onOpenAgentDialog={openAgentDialog}
                  onDraftChange={setDraft}
                  onPost={handlePost}
                  onSummon={handleSummon}
                />
              </>
            ) : (
              <EmptyState
                compact
                className="h-full justify-center pb-0 pt-0"
                icon={MessagesSquare}
                title={t('rooms.noTopics')}
                body={t('rooms.emptyHint')}
                action={{ label: t('rooms.newTopic'), icon: Plus, onClick: openNewTopic }}
              />
            )}
          </section>

          <AgentRail
            running={serviceRunning}
            liveAgents={liveAgents}
            topic={topic}
            agentBusyId={agentBusyId}
            t={t}
            onSummonAgent={handleSummonAgent}
          />
        </div>
      )}

      <NewRoomDialog
        open={newRoomOpen}
        onOpenChange={setNewRoomOpen}
        title={roomTitle}
        presetId={roomPresetId}
        creating={creatingRoom}
        t={t}
        onTitleChange={setRoomTitle}
        onPresetChange={setRoomPresetId}
        onSubmit={handleCreateRoom}
      />

      <NewTopicDialog
        open={newTopicOpen}
        onOpenChange={setNewTopicOpen}
        title={title}
        body={body}
        kind={kind}
        creating={creating}
        t={t}
        onTitleChange={setTitle}
        onBodyChange={setBody}
        onKindChange={setKind}
        onSubmit={handleCreate}
      />

      <AddAgentDialog
        open={agentDialogOpen}
        onOpenChange={setAgentDialogOpen}
        name={agentName}
        url={agentUrl}
        description={agentDescription}
        agentId={agentAgentId}
        skill={agentSkill}
        timeout={agentTimeout}
        addingAgent={addingAgent}
        t={t}
        onNameChange={setAgentName}
        onUrlChange={setAgentUrl}
        onDescriptionChange={setAgentDescription}
        onAgentIdChange={setAgentAgentId}
        onSkillChange={setAgentSkill}
        onTimeoutChange={setAgentTimeout}
        onSubmit={handleAddAgent}
      />
    </div>
  )
}
