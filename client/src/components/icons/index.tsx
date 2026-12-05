import React from 'react';
import { IconBase, type IconProps } from './IconBase';

export type { IconProps };

// ---------------------------------------------------------------------------
// 1. Custom Brand Logo Mark (Isometric Architectural Prism Studio Tile)
// ---------------------------------------------------------------------------
export const LogoMarkIcon: React.FC<IconProps> = ({ active = true, ...props }) => (
  <IconBase {...props}>
    <path
      d="M12 3.25L20 7.75L12 12.25L4 7.75Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.2 : 0}
    />
    <path d="M4 7.75V16.25L12 20.75L20 16.25V7.75" />
    <path d="M12 12.25V20.75" />
    <circle cx="12" cy="7.75" r="1.25" fill="currentColor" stroke="none" />
  </IconBase>
);

// ---------------------------------------------------------------------------
// 2. Four Primary Zones (Collaboration / Tasks / Governance / Assets)
// ---------------------------------------------------------------------------
export const ZoneCollabIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <path
      d="M4.5 6.75C4.5 5.5 5.5 4.5 6.75 4.5H14.25C15.5 4.5 16.5 5.5 16.5 6.75V12.25C16.5 13.5 15.5 14.5 14.25 14.5H9.25L5.75 17.25V14.5H6.75C5.5 14.5 4.5 13.5 4.5 12.25V6.75Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.18 : 0}
    />
    <path d="M16.5 9.25H17.75C18.85 9.25 19.75 10.15 19.75 11.25V16.25C19.75 17.35 18.85 18.25 17.75 18.25H16.25V20.25L13.5 18.25H10.5" />
  </IconBase>
);

export const ZoneTasksIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <rect
      x="3.75"
      y="4.25"
      width="16.5"
      height="15.5"
      rx="2.75"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.14 : 0}
    />
    <path d="M9.25 4.5V19.5" />
    <path d="M14.75 4.5V19.5" />
    <path d="M5.75 9H7.5" />
    <path d="M11.25 12.5H13" />
    <path d="M16.5 10.5L17.5 11.5L18.75 9.75" />
  </IconBase>
);

export const ZoneGovernanceIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <path
      d="M12 3.25L18.75 5.75V11.25C18.75 15.5 15.85 18.85 12 20.5C8.15 18.85 5.25 15.5 5.25 11.25V5.75L12 3.25Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.18 : 0}
    />
    <path d="M9.25 11.75L11.25 13.75L15 9.75" />
  </IconBase>
);

export const ZoneAssetsIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <path
      d="M12 3.5L19.5 7.5L12 11.5L4.5 7.5L12 3.5Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.2 : 0}
    />
    <path d="M4.5 12L12 16L19.5 12" />
    <path d="M4.5 16.5L12 20.5L19.5 16.5" />
  </IconBase>
);

// ---------------------------------------------------------------------------
// 3. Part 3 Required Custom Icon Inventory
// ---------------------------------------------------------------------------
export const RoomIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    {active ? <rect x="3.5" y="3.5" width="17" height="17" rx="4" fill="currentColor" fillOpacity={0.14} stroke="none" /> : null}
    <path d="M9.75 4.75L7.75 19.25" />
    <path d="M16.25 4.75L14.25 19.25" />
    <path d="M5.25 9.5H19.25" />
    <path d="M4.75 14.5H18.75" />
  </IconBase>
);

export const MeetingRoomIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <path d="M4.5 20H19.5" />
    <path d="M6.5 20V5.25C6.5 4.56 7.06 4 7.75 4H15.25C15.94 4 16.5 4.56 16.5 5.25V20" />
    <path
      d="M8.5 5.75L14.25 7.25V18.25L8.5 20V5.75Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.16 : 0}
    />
    <circle cx="12.5" cy="12.25" r="0.85" fill="currentColor" stroke="none" />
  </IconBase>
);

export const DepartmentIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <rect
      x="8.5"
      y="3.75"
      width="7"
      height="4.5"
      rx="1.25"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.18 : 0}
    />
    <path d="M12 8.25V12" />
    <path d="M6.75 15.25V12H17.25V15.25" />
    <rect x="4" y="15.25" width="5.5" height="4.75" rx="1.25" />
    <rect x="14.5" y="15.25" width="5.5" height="4.75" rx="1.25" />
  </IconBase>
);

export const MemberIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <circle
      cx="12"
      cy="8"
      r="3.25"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.2 : 0}
    />
    <path
      d="M5.25 19.25C5.85 15.85 8.55 14 12 14C15.45 14 18.15 15.85 18.75 19.25"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.12 : 0}
    />
  </IconBase>
);

export const SearchIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <circle
      cx="10.75"
      cy="10.75"
      r="6"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.15 : 0}
    />
    <path d="M15.2 15.2L19.75 19.75" />
  </IconBase>
);

export const ApprovalsIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <path
      d="M12 3.5L18.5 6.25V11.75C18.5 15.85 15.7 19.05 12 20.5C8.3 19.05 5.5 15.85 5.5 11.75V6.25L12 3.5Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.18 : 0}
    />
    <path d="M9.25 12L11.25 14L15 9.75" />
  </IconBase>
);

export const SettingsIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <path
      d="M12 3.5L13.6 5.1L15.9 4.5L16.5 6.8L18.8 7.4L18.2 9.7L19.8 11.3L18.2 12.9L18.8 15.2L16.5 15.8L15.9 18.1L13.6 17.5L12 19.1L10.4 17.5L8.1 18.1L7.5 15.8L5.2 15.2L5.8 12.9L4.2 11.3L5.8 9.7L5.2 7.4L7.5 6.8L8.1 4.5L10.4 5.1L12 3.5Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.14 : 0}
    />
    <circle cx="12" cy="11.3" r="2.75" />
  </IconBase>
);

export const TaskBoardIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <rect
      x="4"
      y="4.5"
      width="16"
      height="15"
      rx="2.5"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.14 : 0}
    />
    <path d="M9.25 4.5V19.5" />
    <path d="M14.75 4.5V19.5" />
    <path d="M6 8.5H7.5" />
    <path d="M6 12H7.5" />
    <path d="M11.25 9.5H12.75" />
    <path d="M16.5 11H18" />
  </IconBase>
);

export const MemoryIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <circle
      cx="12"
      cy="12"
      r="3"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.22 : 0}
    />
    <circle cx="6" cy="6.5" r="1.75" />
    <circle cx="18" cy="6.5" r="1.75" />
    <circle cx="6" cy="17.5" r="1.75" />
    <circle cx="18" cy="17.5" r="1.75" />
    <path d="M7.35 7.85L9.8 10.1" />
    <path d="M16.65 7.85L14.2 10.1" />
    <path d="M7.35 16.15L9.8 13.9" />
    <path d="M16.65 16.15L14.2 13.9" />
  </IconBase>
);

export const StudioAddIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <circle
      cx="9.5"
      cy="8.5"
      r="3"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.2 : 0}
    />
    <path d="M4.25 18.75C4.75 15.85 6.85 14.25 9.5 14.25C11.4 14.25 13.05 15.05 14 16.45" />
    <path d="M17.25 12.5V19" />
    <path d="M14 15.75H20.5" />
  </IconBase>
);

export const SendIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M19.75 4.75L10.75 13.75" />
    <path d="M19.75 4.75L14.25 19.75L10.75 13.75L4.75 10.25L19.75 4.75Z" />
  </IconBase>
);

export const AttachIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M15.75 8.25L9.25 14.75C8.15 15.85 8.15 17.65 9.25 18.75C10.35 19.85 12.15 19.85 13.25 18.75L19.25 12.75C21.1 10.9 21.1 7.85 19.25 6C17.4 4.15 14.35 4.15 12.5 6L6.25 12.25C4.95 13.55 4.95 15.65 6.25 16.95" />
  </IconBase>
);

export const MentionIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <circle cx="12" cy="12" r="3.5" />
    <path d="M15.5 8.5V13.25C15.5 14.65 16.55 15.5 17.75 15.5C19.25 15.5 20.25 14.1 20.25 12C20.25 7.45 16.55 3.75 12 3.75C7.45 3.75 3.75 7.45 3.75 12C3.75 16.55 7.45 20.25 12 20.25C13.85 20.25 15.55 19.65 16.9 18.6" />
  </IconBase>
);

export const SlashCommandIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <rect x="4" y="4" width="16" height="16" rx="3.25" />
    <path d="M14 7.75L10 16.25" />
  </IconBase>
);

export const StatusThinkingIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <rect
      x="3.75"
      y="5.25"
      width="16.5"
      height="11.5"
      rx="5.75"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.16 : 0}
    />
    <path d="M8.5 16.75L7 19.5" />
    <circle cx="8.75" cy="11" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="12" cy="11" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="15.25" cy="11" r="0.9" fill="currentColor" stroke="none" />
  </IconBase>
);

export const StatusApprovalIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <circle
      cx="12"
      cy="12"
      r="8.25"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.16 : 0}
    />
    <path d="M12 8V12.5" />
    <circle cx="12" cy="15.75" r="0.9" fill="currentColor" stroke="none" />
  </IconBase>
);

export const StatusOfflineIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <circle cx="12" cy="12" r="7.5" />
    <path d="M6.75 6.75L17.25 17.25" />
  </IconBase>
);

export const ZoomInIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <circle cx="10.75" cy="10.75" r="6" />
    <path d="M15.2 15.2L19.75 19.75" />
    <path d="M10.75 8.25V13.25" />
    <path d="M8.25 10.75H13.25" />
  </IconBase>
);

export const ZoomOutIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <circle cx="10.75" cy="10.75" r="6" />
    <path d="M15.2 15.2L19.75 19.75" />
    <path d="M8.25 10.75H13.25" />
  </IconBase>
);

export const ResetViewIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M8.5 4.5H5.25C4.56 4.5 4 5.06 4 5.75V9" />
    <path d="M15.5 4.5H18.75C19.44 4.5 20 5.06 20 5.75V9" />
    <path d="M8.5 19.5H5.25C4.56 19.5 4 18.94 4 18.25V15" />
    <path d="M15.5 19.5H18.75C19.44 19.5 20 18.94 20 18.25V15" />
    <rect x="8.75" y="8.75" width="6.5" height="6.5" rx="1.25" />
  </IconBase>
);

export const CollapseIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <rect x="3.75" y="4.5" width="16.5" height="15" rx="2.5" />
    <path d="M9 4.5V19.5" />
    <path d="M15.25 9.5L12.75 12L15.25 14.5" />
  </IconBase>
);

export const ExpandIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <rect x="3.75" y="4.5" width="16.5" height="15" rx="2.5" />
    <path d="M9 4.5V19.5" />
    <path d="M13 9.5L15.5 12L13 14.5" />
  </IconBase>
);

export const CloseIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M6.5 6.5L17.5 17.5" />
    <path d="M17.5 6.5L6.5 17.5" />
  </IconBase>
);

export const CheckIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    {active ? <circle cx="12" cy="12" r="8.5" fill="currentColor" fillOpacity={0.14} /> : null}
    <path d="M6.5 12.5L10.25 16.25L17.75 8.25" />
  </IconBase>
);

export const WarningIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <path
      d="M11.15 4.75C11.53 4.08 12.47 4.08 12.85 4.75L20.1 17.5C20.48 18.17 20 19 19.25 19H4.75C4 19 3.52 18.17 3.9 17.5L11.15 4.75Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.16 : 0}
    />
    <path d="M12 9.5V13.25" />
    <circle cx="12" cy="16" r="0.85" fill="currentColor" stroke="none" />
  </IconBase>
);

// ---------------------------------------------------------------------------
// 4. Supporting Unified UI Chrome Icons (Replacing Remaining Stock Icons)
// ---------------------------------------------------------------------------
export const ChatViewIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <path
      d="M4.5 6.5C4.5 5.4 5.4 4.5 6.5 4.5H17.5C18.6 4.5 19.5 5.4 19.5 6.5V14.5C19.5 15.6 18.6 16.5 17.5 16.5H10.25L6 19.75V16.5H6.5C5.4 16.5 4.5 15.6 4.5 14.5V6.5Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.16 : 0}
    />
  </IconBase>
);

export const SplitViewIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <rect
      x="3.75"
      y="4.5"
      width="16.5"
      height="15"
      rx="2.5"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.12 : 0}
    />
    <path d="M12 4.5V19.5" />
  </IconBase>
);

export const OfficeViewIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <path
      d="M12 4L19.5 8.25V15.75L12 20L4.5 15.75V8.25L12 4Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.14 : 0}
    />
    <path d="M4.5 8.25L12 12.5L19.5 8.25" />
    <path d="M12 12.5V20" />
  </IconBase>
);

export const OverviewIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <rect
      x="4"
      y="4"
      width="7"
      height="7"
      rx="1.75"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.18 : 0}
    />
    <rect x="13" y="4" width="7" height="5" rx="1.75" />
    <rect x="4" y="13" width="7" height="7" rx="1.75" />
    <rect
      x="13"
      y="11"
      width="7"
      height="9"
      rx="1.75"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.18 : 0}
    />
  </IconBase>
);

export const BoardViewIcon: React.FC<IconProps> = (props) => <TaskBoardIcon {...props} />;

export const ListViewIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M8.5 7H19.5" />
    <path d="M8.5 12H19.5" />
    <path d="M8.5 17H19.5" />
    <circle cx="5" cy="7" r="1" fill="currentColor" stroke="none" />
    <circle cx="5" cy="12" r="1" fill="currentColor" stroke="none" />
    <circle cx="5" cy="17" r="1" fill="currentColor" stroke="none" />
  </IconBase>
);

export const ChevronDownIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M6.75 9.5L12 14.75L17.25 9.5" />
  </IconBase>
);

export const ChevronRightIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M9.5 6.75L14.75 12L9.5 17.25" />
  </IconBase>
);

export const PlusIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M12 5.25V18.75" />
    <path d="M5.25 12H18.75" />
  </IconBase>
);

export const TrashIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M4.75 7H19.25" />
    <path d="M9.5 7V5.25C9.5 4.7 9.95 4.25 10.5 4.25H13.5C14.05 4.25 14.5 4.7 14.5 5.25V7" />
    <path d="M6.75 7L7.5 18.25C7.55 19.1 8.25 19.75 9.1 19.75H14.9C15.75 19.75 16.45 19.1 16.5 18.25L17.25 7" />
    <path d="M10.25 10.5V16" />
    <path d="M13.75 10.5V16" />
  </IconBase>
);

export const EditIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M15.25 4.75L19.25 8.75L9.25 18.75H5.25V14.75L15.25 4.75Z" />
    <path d="M13.25 6.75L17.25 10.75" />
  </IconBase>
);

export const CopyIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
    <path d="M15.5 8.5V6.5C15.5 5.4 14.6 4.5 13.5 4.5H6.5C5.4 4.5 4.5 5.4 4.5 6.5V13.5C4.5 14.6 5.4 15.5 6.5 15.5H8.5" />
  </IconBase>
);

export const ReplyIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M9 7.5L4.75 11.75L9 16" />
    <path d="M5 11.75H14.25C17.15 11.75 19.25 13.85 19.25 16.75V18" />
  </IconBase>
);

export const RetryIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M5.25 9.25H9.25V5.25" />
    <path d="M5.75 9.25C7.05 6.45 10.1 4.75 13.25 5.25C16.75 5.8 19.25 8.95 19 12.5C18.75 16.1 15.75 19 12.1 19C9.45 19 7.15 17.5 6 15.25" />
  </IconBase>
);

export const StopIcon: React.FC<IconProps> = ({ active = true, ...props }) => (
  <IconBase {...props}>
    <rect
      x="6.25"
      y="6.25"
      width="11.5"
      height="11.5"
      rx="2.25"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.9 : 0}
    />
  </IconBase>
);

export const PlayIcon: React.FC<IconProps> = ({ active = true, ...props }) => (
  <IconBase {...props}>
    <path
      d="M7.5 5.75L18.25 12L7.5 18.25V5.75Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.9 : 0}
    />
  </IconBase>
);

export const PinIcon: React.FC<IconProps> = ({ active = true, ...props }) => (
  <IconBase {...props}>
    <path
      d="M14.75 4.75L19.25 9.25L16.25 11.25L15.75 15.25L13.25 12.75L8.75 17.25L6.75 15.25L11.25 10.75L8.75 8.25L12.75 7.75L14.75 4.75Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.2 : 0}
    />
    <path d="M4.75 19.25L7.75 16.25" />
  </IconBase>
);

export const PinOffIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M14.75 4.75L19.25 9.25L16.5 11.1L16 14.2" />
    <path d="M10.25 8L12.75 7.75L14.75 4.75" />
    <path d="M11.25 12.75L6.75 17.25" />
    <path d="M5 5L19 19" />
  </IconBase>
);

export const LockIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <rect
      x="5.5"
      y="10.5"
      width="13"
      height="9"
      rx="2.25"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.16 : 0}
    />
    <path d="M8.5 10.5V7.75C8.5 5.8 10.05 4.25 12 4.25C13.95 4.25 15.5 5.8 15.5 7.75V10.5" />
    <circle cx="12" cy="15" r="1" fill="currentColor" stroke="none" />
  </IconBase>
);

export const KeyIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <circle cx="8.5" cy="14.5" r="3.75" />
    <path d="M11.25 11.75L18.75 4.25" />
    <path d="M16.25 6.75L18.75 9.25" />
    <path d="M14 9L16 11" />
  </IconBase>
);

export const DatabaseIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <ellipse cx="12" cy="6.5" rx="7.25" ry="2.75" />
    <path d="M4.75 6.5V17.5C4.75 19 8 20.25 12 20.25C16 20.25 19.25 19 19.25 17.5V6.5" />
    <path d="M4.75 12C4.75 13.5 8 14.75 12 14.75C16 14.75 19.25 13.5 19.25 12" />
  </IconBase>
);

export const DownloadIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M12 4.5V15.25" />
    <path d="M8.25 11.75L12 15.5L15.75 11.75" />
    <path d="M4.75 17.25V18.25C4.75 19.1 5.45 19.75 6.25 19.75H17.75C18.55 19.75 19.25 19.1 19.25 18.25V17.25" />
  </IconBase>
);

export const UploadIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M12 15.5V4.75" />
    <path d="M8.25 8.25L12 4.5L15.75 8.25" />
    <path d="M4.75 17.25V18.25C4.75 19.1 5.45 19.75 6.25 19.75H17.75C18.55 19.75 19.25 19.1 19.25 18.25V17.25" />
  </IconBase>
);

export const RefreshIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M19 5.5V9.75H14.75" />
    <path d="M5 18.5V14.25H9.25" />
    <path d="M18.35 9.75C17.25 6.85 14.3 5 11.15 5.35C7.95 5.7 5.5 8.3 5.25 11.5" />
    <path d="M5.65 14.25C6.75 17.15 9.7 19 12.85 18.65C16.05 18.3 18.5 15.7 18.75 12.5" />
  </IconBase>
);

export const ExternalLinkIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M14 4.75H19.25V10" />
    <path d="M10.5 13.5L19.25 4.75" />
    <path d="M18.5 14.5V17.75C18.5 18.6 17.85 19.25 17 19.25H6.25C5.4 19.25 4.75 18.6 4.75 17.75V7C4.75 6.15 5.4 5.5 6.25 5.5H9.5" />
  </IconBase>
);

export const TerminalIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <rect x="3.75" y="4.75" width="16.5" height="14.5" rx="2.5" />
    <path d="M7.75 9.5L10.75 12L7.75 14.5" />
    <path d="M12.5 14.5H16.25" />
  </IconBase>
);

export const CpuIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <rect x="7" y="7" width="10" height="10" rx="1.75" />
    <path d="M9.75 4V7" />
    <path d="M14.25 4V7" />
    <path d="M9.75 17V20" />
    <path d="M14.25 17V20" />
    <path d="M4 9.75H7" />
    <path d="M4 14.25H7" />
    <path d="M17 9.75H20" />
    <path d="M17 14.25H20" />
  </IconBase>
);

export const GlobeIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <circle cx="12" cy="12" r="8" />
    <path d="M4.25 12H19.75" />
    <path d="M12 4C14.1 6.2 15.25 9 15.25 12C15.25 15 14.1 17.8 12 20C9.9 17.8 8.75 15 8.75 12C8.75 9 9.9 6.2 12 4Z" />
  </IconBase>
);

export const PlugIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M9.5 4.75V8.5" />
    <path d="M14.5 4.75V8.5" />
    <path d="M6.75 8.5H17.25V11.25C17.25 14.15 14.9 16.5 12 16.5C9.1 16.5 6.75 14.15 6.75 11.25V8.5Z" />
    <path d="M12 16.5V19.75" />
  </IconBase>
);

export const FileIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M6.25 4.25H13.75L17.75 8.25V19.75H6.25V4.25Z" />
    <path d="M13.5 4.5V8.5H17.5" />
    <path d="M9.25 12.5H14.75" />
    <path d="M9.25 15.75H13.25" />
  </IconBase>
);

export const ImageIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <rect x="4" y="4.75" width="16" height="14.5" rx="2.5" />
    <circle cx="9" cy="9.25" r="1.35" fill="currentColor" stroke="none" />
    <path d="M5.5 17L10 12.5L13.25 15.5L15.75 13.25L18.75 17" />
  </IconBase>
);

export const HistoryIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M5 12C5 8.15 8.15 5 12 5C15.85 5 19 8.15 19 12C19 15.85 15.85 19 12 19C9.35 19 7.05 17.5 5.9 15.25" />
    <path d="M5 7.5V11.75H9.25" />
    <path d="M12 8.75V12.25L14.5 13.75" />
  </IconBase>
);

export const SpinnerIcon: React.FC<IconProps> = ({ className = '', ...props }) => (
  <IconBase className={`animate-spin ${className}`.trim()} {...props}>
    <path d="M12 4.25C16.28 4.25 19.75 7.72 19.75 12" />
    <path d="M12 19.75C7.72 19.75 4.25 16.28 4.25 12" strokeOpacity="0.28" />
  </IconBase>
);

export const ArrowRightIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M5 12H18.5" />
    <path d="M13.5 7L18.75 12L13.5 17" />
  </IconBase>
);

export const ArrowLeftIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M19 12H5.5" />
    <path d="M10.5 7L5.25 12L10.5 17" />
  </IconBase>
);

export const PaletteIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M12 4.25C7.5 4.25 4 7.6 4 11.75C4 15.9 7.35 19.25 11.5 19.25H13.25C14.3 19.25 15.1 18.4 15.1 17.35C15.1 16.85 14.9 16.4 14.6 16.05C14.3 15.7 14.1 15.25 14.1 14.75C14.1 13.75 14.95 12.95 15.95 12.95H17.5C19 12.95 20.25 11.7 20.25 10.2C20.25 6.8 16.45 4.25 12 4.25Z" />
    <circle cx="8.25" cy="10.25" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="11.5" cy="7.75" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="15.25" cy="8.75" r="0.9" fill="currentColor" stroke="none" />
  </IconBase>
);

export const ActivityIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M3.75 12H7.25L9.75 6.25L14.25 17.75L16.75 12H20.25" />
  </IconBase>
);

export const CoinsIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <circle cx="9.75" cy="10.25" r="5" />
    <path d="M14.75 10.25C16.8 10.75 18.25 12.5 18.25 14.65C18.25 17.1 16.25 19.1 13.8 19.1C11.9 19.1 10.3 17.9 9.75 16.15" />
  </IconBase>
);

export const ClockIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 7.75V12.25L15 14" />
  </IconBase>
);

export const BookmarkIcon: React.FC<IconProps> = ({ active, ...props }) => (
  <IconBase {...props}>
    <path
      d="M6.75 4.75H17.25V19.5L12 15.75L6.75 19.5V4.75Z"
      fill={active ? 'currentColor' : 'none'}
      fillOpacity={active ? 0.18 : 0}
    />
  </IconBase>
);

export const PowerIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M12 4.25V11.25" />
    <path d="M7.6 6.85C5.6 8.35 4.5 10.8 4.9 13.45C5.45 17.05 8.55 19.75 12 19.75C15.45 19.75 18.55 17.05 19.1 13.45C19.5 10.8 18.4 8.35 16.4 6.85" />
  </IconBase>
);

export const SparkleIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M12 4L13.75 9.25L19 11L13.75 12.75L12 18L10.25 12.75L5 11L10.25 9.25L12 4Z" />
    <path d="M18.25 4.25V6.75" />
    <path d="M17 5.5H19.5" />
  </IconBase>
);

export const FilterIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <path d="M4.75 6.25H19.25L14 12.25V17.75L10 19.25V12.25L4.75 6.25Z" />
  </IconBase>
);

export const GridIcon: React.FC<IconProps> = (props) => (
  <IconBase {...props}>
    <rect x="4.5" y="4.5" width="6" height="6" rx="1.25" />
    <rect x="13.5" y="4.5" width="6" height="6" rx="1.25" />
    <rect x="4.5" y="13.5" width="6" height="6" rx="1.25" />
    <rect x="13.5" y="13.5" width="6" height="6" rx="1.25" />
  </IconBase>
);

// ---------------------------------------------------------------------------
// 5. Icon Sheet Inventory (Every Part 3 Required Glyph on the 24x24 Grid)
// ---------------------------------------------------------------------------
export interface IconSheetEntry {
  key: string;
  label: string;
  category: 'brand' | 'navigation' | 'workspace' | 'composer' | 'status' | 'controls';
  supportsActive?: boolean;
  Component: React.FC<IconProps>;
}

export const ICON_SHEET_ITEMS: IconSheetEntry[] = [
  // Brand & Primary Zones
  { key: 'logo_mark', label: '品牌标志 (Logo)', category: 'brand', supportsActive: true, Component: LogoMarkIcon },
  { key: 'zone_collab', label: '协作 (Zone 1)', category: 'navigation', supportsActive: true, Component: ZoneCollabIcon },
  { key: 'zone_tasks', label: '任务 (Zone 2)', category: 'navigation', supportsActive: true, Component: ZoneTasksIcon },
  { key: 'zone_governance', label: '治理 (Zone 3)', category: 'navigation', supportsActive: true, Component: ZoneGovernanceIcon },
  { key: 'zone_assets', label: '资产 (Zone 4)', category: 'navigation', supportsActive: true, Component: ZoneAssetsIcon },

  // Workspace Modules & Directory
  { key: 'room', label: '房间', category: 'workspace', supportsActive: true, Component: RoomIcon },
  { key: 'meeting_room', label: '会议室', category: 'workspace', supportsActive: true, Component: MeetingRoomIcon },
  { key: 'department', label: '部门', category: 'workspace', supportsActive: true, Component: DepartmentIcon },
  { key: 'member', label: '成员', category: 'workspace', supportsActive: true, Component: MemberIcon },
  { key: 'search', label: '全局搜索 (⌘K)', category: 'workspace', supportsActive: true, Component: SearchIcon },
  { key: 'approvals', label: '审批中心', category: 'workspace', supportsActive: true, Component: ApprovalsIcon },
  { key: 'settings', label: '系统设置', category: 'workspace', supportsActive: true, Component: SettingsIcon },
  { key: 'task_board', label: '任务板', category: 'workspace', supportsActive: true, Component: TaskBoardIcon },
  { key: 'memory', label: '团队记忆', category: 'workspace', supportsActive: true, Component: MemoryIcon },
  { key: 'studio_add', label: 'Agent Studio', category: 'workspace', supportsActive: true, Component: StudioAddIcon },

  // Composer & Collaboration Actions
  { key: 'send', label: '发送消息', category: 'composer', Component: SendIcon },
  { key: 'attach', label: '上传附件', category: 'composer', Component: AttachIcon },
  { key: 'mention', label: '@ 提及', category: 'composer', Component: MentionIcon },
  { key: 'slash_command', label: '/ 快捷指令', category: 'composer', Component: SlashCommandIcon },

  // Agent Status Companion Glyphs
  { key: 'status_thinking', label: '状态 · 思考/执行', category: 'status', supportsActive: true, Component: StatusThinkingIcon },
  { key: 'status_approval', label: '状态 · 待批准', category: 'status', supportsActive: true, Component: StatusApprovalIcon },
  { key: 'status_offline', label: '状态 · 离线', category: 'status', Component: StatusOfflineIcon },

  // Viewport & System Controls
  { key: 'zoom_in', label: '放大视图', category: 'controls', Component: ZoomInIcon },
  { key: 'zoom_out', label: '缩小视图', category: 'controls', Component: ZoomOutIcon },
  { key: 'reset_view', label: '重置视图', category: 'controls', Component: ResetViewIcon },
  { key: 'collapse', label: '收起栏', category: 'controls', Component: CollapseIcon },
  { key: 'expand', label: '展开栏', category: 'controls', Component: ExpandIcon },
  { key: 'close', label: '关闭', category: 'controls', Component: CloseIcon },
  { key: 'check', label: '确认 / 通过', category: 'controls', supportsActive: true, Component: CheckIcon },
  { key: 'warning', label: '告警 / 提示', category: 'controls', supportsActive: true, Component: WarningIcon },
];
