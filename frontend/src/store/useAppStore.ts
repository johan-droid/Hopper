import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type ThemePreference = 'dark' | 'light' | 'system';
export type FeedbackModalCategory =
  | 'bug_report'
  | 'feature_request'
  | 'general_feedback'
  | 'improvement'
  | 'performance'
  | 'security_report';

interface UiState {
  theme: ThemePreference;
  sidebarCollapsed: boolean;
  commandPaletteOpen: boolean;
  feedbackModalOpen: boolean;
  feedbackInitialCategory: FeedbackModalCategory;
  selectedWorkspaceId: string | null;
  setTheme: (theme: ThemePreference) => void;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  openFeedbackModal: (category?: FeedbackModalCategory) => void;
  closeFeedbackModal: () => void;
  setSelectedWorkspaceId: (id: string | null) => void;
}

/**
 * Client-only UI state. Server data lives exclusively in TanStack Query — this
 * store must never become a second cache of backend records.
 */
export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      theme: 'system',
      sidebarCollapsed: false,
      commandPaletteOpen: false,
      feedbackModalOpen: false,
      feedbackInitialCategory: 'bug_report',
      selectedWorkspaceId: null,
      setTheme: (theme) => set({ theme }),
      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
      openFeedbackModal: (category = 'bug_report') =>
        set({ feedbackModalOpen: true, feedbackInitialCategory: category }),
      closeFeedbackModal: () => set({ feedbackModalOpen: false }),
      setSelectedWorkspaceId: (selectedWorkspaceId) => set({ selectedWorkspaceId }),
    }),
    {
      name: 'hopper.ui',
      partialize: (state) => ({
        theme: state.theme,
        sidebarCollapsed: state.sidebarCollapsed,
        selectedWorkspaceId: state.selectedWorkspaceId,
      }),
    }
  )
);
