export type MissionStepFormatType = 1 | 2 | 3;

export interface WorkflowTreeNode {
  id: string;
  label: string;
  nodeType?: 'folder' | 'document';
  isMissionStep?: boolean;
  stepKey?: string;
  formatType?: MissionStepFormatType;
  reference?: string;
  phase?: string;
  norme?: string;
  sqliteMessageId?: string;
  sqliteConversationId?: string;
  sqliteHasData?: boolean;
  locked?: boolean;
  children?: WorkflowTreeNode[];
}

export interface ClientSessionConfig {
  client: string;
  email?: string;
  userSignature?: string;
}
