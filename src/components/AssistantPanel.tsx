import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCheck,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  MessageSquarePlus,
  Send,
  Unlink,
  Wand2,
  X,
} from 'lucide-react';
import {
  AssistantMessage,
  AssistantStatusResponse,
  ProposedAiEdit,
} from '../types/pdf';

interface AssistantPanelProps {
  status: AssistantStatusResponse | null;
  provider: 'openrouter' | 'builtin';
  selectedModel: string;
  hasSelectedBlock: boolean;
  activePageNumber: number;
  totalPages: number;
  messages: AssistantMessage[];
  busy: boolean;
  error: string | null;
  onChangeProvider: (provider: 'openrouter' | 'builtin') => void;
  onChangeModel: (model: string) => void;
  onConnectOpenRouter: () => void;
  onDisconnectOpenRouter: () => void;
  onRunRequest: (params: {
    action: 'summarize' | 'edit' | 'chat';
    prompt: string;
    scope: 'selected' | 'page' | 'document';
  }) => void;
  onApplyEdit: (messageId: string, edit: ProposedAiEdit) => void;
  onDismissEdit: (messageId: string, editId: string) => void;
  onApplyAllEdits: (messageId: string) => void;
  onFocusEditBlock: (pageId: string, blockId: string) => void;
  onHoverEditBlock: (blockId: string | null) => void;
  onCopySummary: (text: string) => void;
  onAddSummaryAsNote: (text: string) => void;
  onClearError: () => void;
}

export const AssistantPanel: React.FC<AssistantPanelProps> = ({
  status,
  provider,
  selectedModel,
  hasSelectedBlock,
  activePageNumber,
  totalPages,
  messages,
  busy,
  error,
  onChangeProvider,
  onChangeModel,
  onConnectOpenRouter,
  onDisconnectOpenRouter,
  onRunRequest,
  onApplyEdit,
  onDismissEdit,
  onApplyAllEdits,
  onFocusEditBlock,
  onHoverEditBlock,
  onCopySummary,
  onAddSummaryAsNote,
  onClearError,
}) => {
  const [scope, setScope] = useState<'selected' | 'page' | 'document'>(
    hasSelectedBlock ? 'selected' : 'page'
  );
  const [prompt, setPrompt] = useState('');
  const [composerAction, setComposerAction] = useState<'edit' | 'summarize'>('edit');
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hasSelectedBlock && scope === 'selected') {
      setScope('page');
    }
  }, [hasSelectedBlock, scope]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, busy]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = prompt.trim();
    if (!cleaned || busy) return;
    setPrompt('');
    onRunRequest({
      action: composerAction === 'summarize' ? 'summarize' : 'edit',
      prompt: cleaned,
      scope,
    });
  };

  const openrouterModels = status?.openrouterModels || [];
  const openrouterConnected = Boolean(status?.openrouterConnected);

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-white">
      {/* Provider & OAuth Connection Section */}
      <div className="px-4 py-3 border-b border-[#E2E5EC] space-y-2.5 shrink-0">
        <div className="grid grid-cols-2 h-8 bg-[#F8F9FB] border border-[#E2E5EC] rounded-md p-0.5 gap-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => onChangeProvider('builtin')}
            className={`rounded font-medium transition-colors whitespace-nowrap ${
              provider === 'builtin'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            Built-in Model
          </button>
          <button
            type="button"
            onClick={() => onChangeProvider('openrouter')}
            className={`rounded font-medium transition-colors whitespace-nowrap ${
              provider === 'openrouter'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            OpenRouter{openrouterConnected ? ' · On' : ''}
          </button>
        </div>

        {provider === 'openrouter' ? (
          openrouterConnected ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#16A34A] font-medium">
                  Connected ({status?.openrouterSource === 'oauth' ? 'OAuth' : 'Env'})
                </span>
                {status?.openrouterSource === 'oauth' && (
                  <button
                    type="button"
                    onClick={onDisconnectOpenRouter}
                    className="text-[#6B7280] hover:text-[#DC2626] inline-flex items-center gap-1 transition-colors"
                  >
                    <Unlink className="w-3 h-3" />
                    Disconnect
                  </button>
                )}
              </div>
              <select
                value={selectedModel}
                onChange={(e) => onChangeModel(e.target.value)}
                aria-label="Select OpenRouter model"
                className="w-full h-8 px-2.5 text-xs bg-[#F8F9FB] border border-[#E2E5EC] rounded-md text-[#111827] focus:outline-none focus:border-[#1D4ED8]"
              >
                {openrouterModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="space-y-2 bg-[#F8F9FB] border border-[#E2E5EC] rounded-lg p-2.5">
              <p className="text-[11px] leading-relaxed text-[#4B5563]">
                Connect your OpenRouter account via OAuth popup to edit and summarize with GPT-4o, Claude, and more.
              </p>
              <button
                type="button"
                onClick={onConnectOpenRouter}
                className="w-full h-8 px-3 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md flex items-center justify-center gap-1.5 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Connect OpenRouter
              </button>
            </div>
          )
        ) : (
          <div className="flex items-center justify-between text-[11px] text-[#6B7280]">
            <span>Zero-setup document assistant</span>
            <span className={status?.builtinReady ? 'text-[#16A34A] font-medium' : 'text-[#D97706]'}>
              {status?.builtinReady ? 'Ready' : 'Check secret'}
            </span>
          </div>
        )}
      </div>

      {/* Scope & Quick Presets */}
      <div className="px-4 py-3 border-b border-[#E2E5EC] space-y-2.5 shrink-0">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-[#6B7280]">Target Scope</span>
          <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
            {scope === 'selected'
              ? '1 block'
              : scope === 'page'
              ? `Page ${activePageNumber}`
              : `${totalPages} pages`}
          </span>
        </div>

        <div className="grid grid-cols-3 h-7 bg-[#F8F9FB] border border-[#E2E5EC] rounded-md p-0.5 gap-0.5 text-[11px]">
          <button
            type="button"
            disabled={!hasSelectedBlock}
            onClick={() => setScope('selected')}
            title={hasSelectedBlock ? 'Target selected text block' : 'Select a text block on the page first'}
            className={`rounded font-medium transition-colors disabled:opacity-40 whitespace-nowrap ${
              scope === 'selected'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            Block
          </button>
          <button
            type="button"
            onClick={() => setScope('page')}
            className={`rounded font-medium transition-colors whitespace-nowrap ${
              scope === 'page'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            Page {activePageNumber}
          </button>
          <button
            type="button"
            onClick={() => setScope('document')}
            className={`rounded font-medium transition-colors whitespace-nowrap ${
              scope === 'document'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            Full PDF
          </button>
        </div>

        {/* One-Click Presets */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              onRunRequest({
                action: 'summarize',
                prompt: 'Provide a concise executive summary with key takeaways, figures, and action items.',
                scope: scope === 'selected' ? 'document' : scope,
              })
            }
            className="h-7 px-2 text-[11px] font-medium text-[#111827] bg-[#F8F9FB] hover:bg-[#ECEFF4] border border-[#E2E5EC] rounded-md flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-40 transition-colors"
          >
            <FileText className="w-3 h-3 text-[#4B5563]" />
            Summarize
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              onRunRequest({
                action: 'edit',
                prompt: 'Fix any grammar, spelling, or awkward phrasing while keeping the original meaning and approximate length.',
                scope,
              })
            }
            className="h-7 px-2 text-[11px] font-medium text-[#111827] bg-[#F8F9FB] hover:bg-[#ECEFF4] border border-[#E2E5EC] rounded-md flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-40 transition-colors"
          >
            <Wand2 className="w-3 h-3 text-[#4B5563]" />
            Proofread
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              onRunRequest({
                action: 'edit',
                prompt: 'Tighten and shorten the text by roughly 20 percent so it reads more crisp and executive.',
                scope,
              })
            }
            className="h-7 px-2 text-[11px] font-medium text-[#111827] bg-[#F8F9FB] hover:bg-[#ECEFF4] border border-[#E2E5EC] rounded-md whitespace-nowrap disabled:opacity-40 transition-colors"
          >
            Make Concise
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              onRunRequest({
                action: 'edit',
                prompt: 'Polish the tone to be clear, formal, and persuasive for senior stakeholders.',
                scope,
              })
            }
            className="h-7 px-2 text-[11px] font-medium text-[#111827] bg-[#F8F9FB] hover:bg-[#ECEFF4] border border-[#E2E5EC] rounded-md whitespace-nowrap disabled:opacity-40 transition-colors"
          >
            Formal Tone
          </button>
        </div>
      </div>

      {/* Conversation & Diff Preview Timeline */}
      <div className="flex-1 overflow-y-auto studio-scroll p-4 space-y-4">
        {error && (
          <div className="p-2.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0 leading-relaxed">{error}</div>
            <button
              type="button"
              onClick={onClearError}
              className="text-[#991B1B]/70 hover:text-[#991B1B]"
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {messages.length === 0 && !busy && (
          <div className="py-6 text-center space-y-2">
            <p className="text-xs font-medium text-[#374151]">
              Summarize or edit PDF text with preview diffs
            </p>
            <p className="text-[11px] leading-relaxed text-[#6B7280]">
              Pick a quick action above or describe the change you want. Every text edit displays a Before / After preview before touching your document.
            </p>
          </div>
        )}

        {messages.map((msg) => {
          if (msg.role === 'user') {
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[90%] bg-[#EFF6FF] border border-[#DBEAFE] text-[#1E3A8A] rounded-lg px-3 py-2 text-xs leading-relaxed">
                  {msg.content}
                </div>
              </div>
            );
          }

          const pendingEdits = (msg.edits || []).filter((e) => e.status === 'pending');

          return (
            <div key={msg.id} className="space-y-2.5">
              <div className="bg-[#F8F9FB] border border-[#E2E5EC] rounded-lg p-3 space-y-2">
                {msg.providerLabel && (
                  <div className="text-[10px] font-mono text-[#6B7280]">{msg.providerLabel}</div>
                )}
                <div className="text-xs text-[#111827] leading-relaxed whitespace-pre-wrap">
                  {msg.content}
                </div>
                {msg.action === 'summarize' && (
                  <div className="pt-2 border-t border-[#E2E5EC] flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onCopySummary(msg.content)}
                      className="text-[11px] font-medium text-[#4B5563] hover:text-[#111827] inline-flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      Copy
                    </button>
                    <span className="text-[#CBD5E1]" aria-hidden="true">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() => onAddSummaryAsNote(msg.content)}
                      className="text-[11px] font-medium text-[#1D4ED8] hover:underline inline-flex items-center gap-1"
                    >
                      <MessageSquarePlus className="w-3 h-3" />
                      Pin as Sticky Note
                    </button>
                  </div>
                )}
              </div>

              {/* Bulk Apply All Header */}
              {pendingEdits.length > 1 && (
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    {pendingEdits.length} proposed changes
                  </span>
                  <button
                    type="button"
                    onClick={() => onApplyAllEdits(msg.id)}
                    className="h-7 px-2.5 text-[11px] font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md inline-flex items-center gap-1 transition-colors"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    Apply All ({pendingEdits.length})
                  </button>
                </div>
              )}

              {/* Per-Block Preview Diff Cards */}
              {msg.edits && msg.edits.length > 0 && (
                <div className="space-y-2">
                  {msg.edits.map((edit) => (
                    <div
                      key={edit.id}
                      onMouseEnter={() => onHoverEditBlock(edit.blockId)}
                      onMouseLeave={() => onHoverEditBlock(null)}
                      className={`border rounded-lg p-2.5 space-y-2 transition-colors ${
                        edit.status === 'applied'
                          ? 'border-[#BBF7D0] bg-[#F0FDF4]/50'
                          : edit.status === 'dismissed'
                          ? 'border-[#E2E5EC] bg-[#F8F9FB] opacity-60'
                          : 'border-[#E2E5EC] bg-white hover:border-[#93C5FD]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => onFocusEditBlock(edit.pageId, edit.blockId)}
                          className="font-mono tabular-nums text-[#1D4ED8] hover:underline shrink-0"
                        >
                          Page {edit.pageNumber}
                        </button>
                        <span className="text-[#6B7280] truncate">{edit.reason}</span>
                      </div>

                      <div className="space-y-1.5 text-[11px] leading-relaxed">
                        <div className="rounded bg-[#FEF2F2] px-2 py-1.5 text-[#991B1B]">
                          <span className="font-semibold mr-1.5">Before:</span>
                          <span className="line-through opacity-85">{edit.originalText}</span>
                        </div>
                        <div className="rounded bg-[#F0FDF4] px-2 py-1.5 text-[#166534]">
                          <span className="font-semibold mr-1.5">After:</span>
                          <span>{edit.proposedText}</span>
                        </div>
                      </div>

                      {edit.status === 'pending' ? (
                        <div className="flex items-center justify-end gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={() => onDismissEdit(msg.id, edit.id)}
                            className="h-7 px-2.5 text-[11px] font-medium text-[#6B7280] hover:text-[#111827] bg-[#F8F9FB] hover:bg-[#ECEFF4] border border-[#E2E5EC] rounded-md transition-colors"
                          >
                            Dismiss
                          </button>
                          <button
                            type="button"
                            onClick={() => onApplyEdit(msg.id, edit)}
                            className="h-7 px-2.5 text-[11px] font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md inline-flex items-center gap-1 transition-colors"
                          >
                            <Check className="w-3 h-3" />
                            Apply
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-end text-[11px] font-medium">
                          {edit.status === 'applied' ? (
                            <span className="text-[#16A34A] inline-flex items-center gap-1">
                              <Check className="w-3 h-3" />
                              Applied to PDF
                            </span>
                          ) : (
                            <span className="text-[#6B7280]">Dismissed</span>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {busy && (
          <div className="flex items-center gap-2 text-xs text-[#4B5563] bg-[#F8F9FB] border border-[#E2E5EC] rounded-lg px-3 py-2.5">
            <Loader2 className="w-3.5 h-3.5 text-[#1D4ED8] animate-spin shrink-0" />
            <span>Analyzing PDF text and preparing preview...</span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Prompt Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-[#E2E5EC] bg-[#F8F9FB] space-y-2 shrink-0"
      >
        <div className="flex items-center justify-between text-[11px]">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setComposerAction('edit')}
              className={`px-2 py-0.5 rounded font-medium transition-colors ${
                composerAction === 'edit'
                  ? 'bg-white text-[#1D4ED8] border border-[#BFDBFE]'
                  : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              Propose Edits
            </button>
            <button
              type="button"
              onClick={() => setComposerAction('summarize')}
              className={`px-2 py-0.5 rounded font-medium transition-colors ${
                composerAction === 'summarize'
                  ? 'bg-white text-[#1D4ED8] border border-[#BFDBFE]'
                  : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              Summarize / Ask
            </button>
          </div>
          <span className="text-[10px] text-[#9CA3AF]">Enter to run</span>
        </div>

        <div className="flex items-end gap-1.5">
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={
              composerAction === 'edit'
                ? 'e.g. Rewrite the executive summary to be punchier...'
                : 'e.g. Summarize key payment terms and deadlines...'
            }
            className="flex-1 px-2.5 py-2 text-xs bg-white border border-[#E2E5EC] rounded-md text-[#111827] resize-none focus:outline-none focus:border-[#1D4ED8]"
          />
          <button
            type="submit"
            disabled={busy || !prompt.trim()}
            aria-label="Send assistant request"
            className="h-9 w-9 shrink-0 rounded-md bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-40 text-white flex items-center justify-center transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
      </form>
    </div>
  );
};
