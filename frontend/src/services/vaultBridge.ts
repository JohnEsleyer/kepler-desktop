import { BookMeta, BookVolume, ChapterViewMode, PageTag, RootBookEntry, RootSearchEntry, VaultScanResult } from '../types/vault';
import { Call } from '@wailsio/runtime';

export const VaultAPI = {
  getRootDirectory: async (): Promise<string> => {
    return (await Call.ByName('changeme/services.VaultService.GetRootDirectory')) as string;
  },
  getRootName: async (): Promise<string> => {
    return (await Call.ByName('changeme/services.VaultService.GetRootName')) as string;
  },
  setRootName: async (name: string): Promise<string> => {
    return (await Call.ByName('changeme/services.VaultService.SetRootName', name)) as string;
  },
  chooseRootFolder: async (): Promise<string> => {
    return (await Call.ByName('changeme/services.VaultService.ChooseRootFolder')) as string;
  },
  setRootDirectory: async (path: string): Promise<VaultScanResult> => {
    return (await Call.ByName('changeme/services.VaultService.SetRootDirectory', path)) as VaultScanResult;
  },
  createWorkspace: async (name: string): Promise<VaultScanResult> => {
    return (await Call.ByName('changeme/services.VaultService.CreateWorkspace', name)) as VaultScanResult;
  },
  touchBookOpened: async (bookPath: string): Promise<void> => {
    await Call.ByName('changeme/services.VaultService.TouchBookOpened', bookPath);
  },
  setChapterDefaultView: async (bookPath: string, fileName: string, view: ChapterViewMode): Promise<void> => {
    await Call.ByName('changeme/services.VaultService.SetChapterDefaultView', bookPath, fileName, view);
  },
  scanVault: async (): Promise<VaultScanResult> => {
    return (await Call.ByName('changeme/services.VaultService.ScanVault')) as VaultScanResult;
  },
  listRootNotebooks: async (): Promise<RootBookEntry[]> => {
    return (await Call.ByName('changeme/services.VaultService.ListRootNotebooks')) as RootBookEntry[];
  },
  listRootSearchEntries: async (): Promise<RootSearchEntry[]> => {
    return (await Call.ByName('changeme/services.VaultService.ListRootSearchEntries')) as RootSearchEntry[];
  },
  getItemTags: async (bookPath: string, itemId: string): Promise<PageTag[]> => {
    return (await Call.ByName('changeme/services.VaultService.GetItemTags', bookPath, itemId)) as PageTag[];
  },
  saveItemTag: async (tag: PageTag): Promise<PageTag> => {
    return (await Call.ByName('changeme/services.VaultService.SaveItemTag', tag)) as PageTag;
  },
  deleteItemTag: async (tagId: string): Promise<void> => {
    await Call.ByName('changeme/services.VaultService.DeleteItemTag', tagId);
  },
  getActiveVault: async (): Promise<string> => {
    return (await Call.ByName('changeme/services.VaultService.GetActiveVault')) as string;
  },
  chooseVaultFolder: async (): Promise<string> => {
    return (await Call.ByName('changeme/services.VaultService.ChooseVaultFolder')) as string;
  },
  openTerminalPath: async (path: string): Promise<string> => {
    return (await Call.ByName('changeme/services.VaultService.OpenTerminalPath', path)) as string;
  },
  switchWorkspace: async (path: string): Promise<VaultScanResult> => {
    return (await Call.ByName('changeme/services.VaultService.SwitchWorkspace', path)) as VaultScanResult;
  },
  closeWorkspace: async (path: string): Promise<VaultScanResult> => {
    return (await Call.ByName('changeme/services.VaultService.CloseWorkspace', path)) as VaultScanResult;
  },
  deleteWorkspace: async (path: string): Promise<VaultScanResult> => {
    return (await Call.ByName('changeme/services.VaultService.DeleteWorkspace', path)) as VaultScanResult;
  },
  saveChapter: async (bookPath: string, fileName: string, content: string): Promise<void> => {
    await Call.ByName('changeme/services.VaultService.SaveChapter', bookPath, fileName, content);
  },
  createChapter: async (bookPath: string, title: string, volume?: number): Promise<string> => {
    if (volume !== undefined && volume >= 1) {
      return (await Call.ByName('changeme/services.VaultService.CreateChapterInVolume', bookPath, title, volume)) as string;
    }
    return (await Call.ByName('changeme/services.VaultService.CreateChapter', bookPath, title)) as string;
  },
  createVolume: async (bookPath: string, title: string): Promise<BookVolume> => {
    return (await Call.ByName('changeme/services.VaultService.CreateVolume', bookPath, title)) as BookVolume;
  },
  renameVolume: async (bookPath: string, volumeNumber: number, newTitle: string): Promise<void> => {
    await Call.ByName('changeme/services.VaultService.RenameVolume', bookPath, volumeNumber, newTitle);
  },
  deleteVolume: async (bookPath: string, volumeNumber: number): Promise<number> => {
    return (await Call.ByName('changeme/services.VaultService.DeleteVolume', bookPath, volumeNumber)) as number;
  },
  moveChapterToVolume: async (bookPath: string, fileName: string, targetVolume: number): Promise<void> => {
    await Call.ByName('changeme/services.VaultService.MoveChapterToVolume', bookPath, fileName, targetVolume);
  },
  deleteChapter: async (bookPath: string, fileName: string): Promise<void> => {
    await Call.ByName('changeme/services.VaultService.DeleteChapter', bookPath, fileName);
  },
  reorderChapters: async (bookPath: string, fileNames: string[]): Promise<void> => {
    await Call.ByName('changeme/services.VaultService.ReorderChapters', bookPath, fileNames);
  },
  createSubpage: async (bookPath: string, initialTitle: string): Promise<any> => {
    return await Call.ByName('changeme/services.VaultService.CreateSubpage', bookPath, initialTitle);
  },
  saveSubpage: async (bookPath: string, subpageID: string, content: string): Promise<void> => {
    await Call.ByName('changeme/services.VaultService.SaveSubpage', bookPath, subpageID, content);
  },
  getSubpage: async (bookPath: string, subpageID: string): Promise<any> => {
    return await Call.ByName('changeme/services.VaultService.GetSubpage', bookPath, subpageID);
  },
  deleteSubpage: async (bookPath: string, subpageID: string): Promise<void> => {
    await Call.ByName('changeme/services.VaultService.DeleteSubpage', bookPath, subpageID);
  },
  scanOrphanSubpages: async (bookPath: string): Promise<any[]> => {
    return (await Call.ByName('changeme/services.VaultService.ScanOrphanSubpages', bookPath)) as any[];
  },
  scanWorkspaceOrphans: async (): Promise<any[]> => {
    return (await Call.ByName('changeme/services.VaultService.ScanWorkspaceOrphans')) as any[];
  },
  createBook: async (
    title: string,
    desc: string,
    tags: string,
    preset: string,
    showTitleOnCover: boolean,
    coverDataUri: string
  ): Promise<string> => {
    return (await Call.ByName(
      'changeme/services.VaultService.CreateBook',
      title,
      desc,
      tags,
      preset,
      showTitleOnCover,
      coverDataUri
    )) as string;
  },
  updateBookMeta: async (bookPath: string, meta: BookMeta): Promise<void> => {
    await Call.ByName('changeme/services.VaultService.UpdateBookMeta', bookPath, meta);
  },
  deleteBook: async (bookPath: string): Promise<void> => {
    await Call.ByName('changeme/services.VaultService.DeleteBook', bookPath);
  },
  saveQuestions: async (bookPath: string, questionsJson: string): Promise<void> => {
    await Call.ByName('changeme/services.VaultService.SaveQuestions', bookPath, questionsJson);
  },
  saveVisual: async (bookPath: string, fileName: string, content: string): Promise<void> => {
    await Call.ByName('changeme/services.VaultService.SaveVisual', bookPath, fileName, content);
  },
  deleteVisual: async (bookPath: string, fileName: string): Promise<void> => {
    await Call.ByName('changeme/services.VaultService.DeleteVisual', bookPath, fileName);
  },
  exportVaultZip: async (): Promise<string> => {
    return (await Call.ByName('changeme/services.VaultService.ExportVaultZip')) as string;
  },
  getDBSize: async (): Promise<number> => {
    return (await Call.ByName('changeme/services.VaultService.GetDBSize')) as number;
  },
  chooseAndReplaceDB: async (): Promise<VaultScanResult | null> => {
    return (await Call.ByName('changeme/services.VaultService.ChooseAndReplaceDB')) as VaultScanResult | null;
  },
  getActivityLogs: async (): Promise<string[]> => {
    return (await Call.ByName('changeme/services.VaultService.GetActivityLogs')) as string[];
  },
  clearActivityLogs: async (): Promise<void> => {
    await Call.ByName('changeme/services.VaultService.ClearActivityLogs');
  },
};

export interface DiscoveredDevice {
  id: string;
  name: string;
  platform: string;
  rootName: string;
  address: string;
  port: number;
  version: string;
}

export interface TransferResult {
  success: boolean;
  message: string;
  targetName: string;
  targetRootName: string;
  files: number;
  bytes: number;
}

export interface TransferProgress {
  phase: string;
  percent: number;
  message: string;
}

export interface IncomingTransferState {
  id: string;
  senderName: string;
  senderPlatform: string;
  rootName: string;
  phase: 'pending' | 'receiving' | 'installing' | 'done' | 'refused' | 'error';
  receivedBytes: number;
  totalBytes: number;
  percent: number;
  message: string;
}

export const LocalSyncAPI = {
  getLocalInfo: async (): Promise<DiscoveredDevice> => {
    return (await Call.ByName('changeme/services.LocalSyncService.GetLocalInfo')) as DiscoveredDevice;
  },
  discoverDevices: async (): Promise<DiscoveredDevice[]> => {
    return (await Call.ByName('changeme/services.LocalSyncService.DiscoverDevices')) as DiscoveredDevice[];
  },
  transferToDevice: async (host: string, port: number): Promise<TransferResult> => {
    return (await Call.ByName('changeme/services.LocalSyncService.TransferToDevice', host, port)) as TransferResult;
  },
  acceptIncomingTransfer: async (id: string): Promise<boolean> => {
    return (await Call.ByName('changeme/services.LocalSyncService.AcceptIncomingTransfer', id)) as boolean;
  },
  refuseIncomingTransfer: async (id: string): Promise<boolean> => {
    return (await Call.ByName('changeme/services.LocalSyncService.RefuseIncomingTransfer', id)) as boolean;
  },
};
