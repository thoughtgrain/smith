"""
Lucide (and Smith's own icon components) → Lookout glyphs.

The single source for the swap: the plan's tables are printed from it, and the code change reads
it too. Each entry is (lookout glyph, status), where status is:
  have   – the glyph is already in Icons/lookout_icons.py
  new    – needs drawing (into the library first, reviewed on the Icons canvas)
  brand  – a third-party mark; stays as it is
  keep   – not a glyph (a spinner); stays
"""

H, N, B, K = 'have', 'new', 'brand', 'keep'

MAP = {
  # basics
  'Check': ('check', H), 'CheckIcon': ('check', H), 'CheckCheck': ('check-double', N),
  'X': ('close', H), 'XIcon': ('close', H),
  'Plus': ('plus', H), 'Minus': ('minus', H),
  'ChevronDown': ('chevron-down', H), 'ChevronDownIcon': ('chevron-down', H),
  'ChevronRight': ('chevron-right', H), 'ChevronRightIcon': ('chevron-right', H),
  'ChevronLeft': ('chevron-left', H), 'ChevronLeftIcon': ('chevron-left', H),
  'ChevronUp': ('chevron-up', N), 'ArrowUpDown': ('chevron-up-down', H),
  'ArrowUp': ('arrow-up', H), 'ArrowDown': ('arrow-down', H), 'ArrowLeft': ('arrow-left', N),
  'ArrowUpRight': ('open-external', N), 'ExternalLink': ('open-external', N),
  'CornerDownLeft': ('key-return', H), 'CornerDownRight': ('indent-reply', N),
  'MoreHorizontal': ('more', H),
  'Copy': ('copy', H), 'ClipboardPaste': ('paste', N), 'Scissors': ('cut', N),
  'Trash2': ('trash', H),
  'Search': ('search', H), 'TextSearch': ('search', H), 'FolderSearch': ('search', H),
  'ZoomIn': ('zoom-in', N), 'ZoomOut': ('zoom-out', N),
  'Maximize2': ('expand', N), 'Minimize2': ('collapse', N), 'Shrink': ('collapse', N),
  'RefreshCw': ('sync', H), 'RefreshCcw': ('sync', H), 'RotateCw': ('sync', H),
  'RotateCcw': ('undo', H), 'Undo2': ('undo', H), 'Redo2': ('redo', N),
  'Send': ('send', H), 'Reply': ('reply', N), 'Share': ('share', N),
  'Download': ('download', H), 'Upload': ('upload', N), 'ArrowUpFromLine': ('upload', N),
  'Link': ('link', H), 'Link2': ('link', H), 'Link2Off': ('unlink', N),
  'Paperclip': ('attach', N),
  'Lock': ('lock', H), 'LockOpen': ('unlock', N),
  'Eye': ('eye', N), 'EyeOff': ('eye-off', N),
  'Pin': ('pin', H), 'PinOff': ('pin-off', N),
  'Star': ('star', H), 'Flag': ('flag', N), 'FlagOff': ('flag-off', N),
  'Tag': ('tag', H), 'Hash': ('hash', N),
  'Bell': ('bell', H), 'Info': ('info', H), 'HelpCircle': ('help', H),
  'AlertTriangle': ('warning', H), 'TriangleAlert': ('warning', H),
  'AlertCircle': ('error', H), 'CircleAlert': ('error', H),
  'MessageSquareWarning': ('warning', H),
  'Grip': ('grip', N), 'GripVertical': ('grip', N), 'GripHorizontal': ('grip-horizontal', N),
  'Square': ('stop', H), 'Play': ('play', H), 'PauseCircle': ('pause', H),
  'Power': ('power', H), 'PowerOff': ('power-off', N),
  'Ban': ('circle-slash', N), 'CircleSlash': ('circle-slash', N), 'SquareSlash': ('slash-command', N),
  'LogOut': ('sign-out', N), 'Loader2': ('spinner', N),

  # status circles (also TodoStateIcons)
  'Circle': ('circle', N), 'CircleIcon': ('circle', N), 'CircleDashed': ('circle-dashed', N),
  'CircleDot': ('circle-dot', N), 'CheckCircle2': ('check-circle', N), 'CircleCheck': ('check-circle', N),
  'CheckCircle': ('check-circle', N), 'XCircle': ('x-circle', N), 'CircleX': ('x-circle', N),
  'MinusCircle': ('minus-circle', N),

  # chat, sessions, agents
  'MessageSquare': ('chat', N), 'MessagesSquare': ('chat', N), 'MessageSquareText': ('chat', N),
  'MessageSquareMore': ('chat', N), 'MessageCircleMore': ('chat', N),
  'MessageSquarePlus': ('compose', N), 'SquarePen': ('compose', N),
  'Bot': ('agent', N), 'Brain': ('think', N), 'Sparkles': ('spark', H), 'Lightbulb': ('lamp', H),
  'Wrench': ('tool', N), 'Zap': ('automation', N), 'Workflow': ('automation', N),
  'Webhook': ('webhook', N), 'DatabaseZap': ('source', N), 'Plug': ('plug', N),
  'Hand': ('hand', N), 'Radio': ('broadcast', N), 'Activity': ('activity', N),
  'Cake': ('feed', H),  # What's New in the sidebar footer

  # files and folders
  'File': ('file', H), 'FileText': ('file', H), 'FileJson': ('file', H), 'FileCode': ('file-code', N),
  'FileDiff': ('compare', H), 'FilePen': ('file-edit', N), 'FilePenLine': ('file-edit', N),
  'FilePlus': ('file-add', N), 'FilePlus2': ('file-add', N),
  'Folder': ('folder', H), 'FolderIcon': ('folder', H), 'FolderOpen': ('folder', H),
  'FolderSymlinkIcon': ('folder', H), 'FolderPlus': ('folder-add', N), 'FolderKanban': ('project', H),
  'FolderGit2': ('repo', N), 'Archive': ('archive', N), 'ArchiveRestore': ('unarchive', N),
  'Image': ('image', H), 'Camera': ('camera', N), 'HardDrive': ('drive', N),
  'Inbox': ('inbox', H), 'Mail': ('mail', N), 'MailOpen': ('mail-open', N), 'MailPlus': ('mail', N),
  'BookOpen': ('library', H), 'NotebookPen': ('note', H), 'Newspaper': ('feed', H),

  # editing
  'Pencil': ('pen', H), 'PenLine': ('pen', H), 'PencilLine': ('pen', H),
  'Bold': ('bold', H), 'Italic': ('italic', H), 'Strikethrough': ('strikethrough', H),
  'Code': ('code', H), 'CodeXml': ('code', H), 'Braces': ('code', H), 'Sigma': ('math', N),
  'Type': ('text', N), 'AlignLeft': ('section', H), 'SpellCheck': ('style-check', H), 'List': ('list-bullet', H),
  'ListTodo': ('checklist', H), 'ListChecks': ('checklist', H), 'ListFilter': ('filter', H),
  'Table2': ('table', H), 'Sheet': ('table', H), 'TextSelect': ('select-text', N),

  # layout and windows
  'AppWindow': ('window', H), 'PanelsTopLeft': ('window', H), 'Monitor': ('display', H), 'Laptop': ('display', H),
  'PanelLeft': ('sidebar', H), 'PanelRight': ('sidebar-right', N), 'PanelRightOpen': ('sidebar-right', N),
  'Columns2': ('columns', N), 'LayoutGrid': ('grid', N), 'Layers': ('layers', N), 'Group': ('group', N),
  'MousePointer2': ('pointer', N), 'MousePointerClick': ('pointer', N), 'Focus': ('focus', H),
  'Crosshair': ('target', N), 'Smile': ('emoji', N),

  # places, people, system
  'Globe': ('globe', H), 'Globe2': ('globe', H), 'Languages': ('language', N),
  'Cloud': ('cloud', N), 'CloudOff': ('cloud-off', N), 'CloudUpload': ('cloud-upload', N),
  'CloudCheck': ('cloud-check', N), 'CloudAlert': ('cloud-alert', N), 'Server': ('server', N),
  'User': ('me', H), 'UserCircle': ('me', H), 'Users': ('crew', H), 'Building2': ('workspace', N),
  'Briefcase': ('project', H),
  'Clock': ('clock', N), 'Clock3': ('clock', N), 'History': ('history', H),
  'Calendar': ('calendar', H), 'CalendarDays': ('calendar', H),
  'Settings': ('settings', H), 'Settings2': ('settings', H), 'ToggleRight': ('toggle', N),
  'Palette': ('palette', N), 'Keyboard': ('keyboard', H), 'Cpu': ('chip', H),
  'Key': ('key', N), 'KeyRound': ('key', N),
  'Shield': ('shield', N), 'ShieldCheck': ('shield-check', N), 'ShieldAlert': ('shield-alert', N),
  'Sun': ('today', H), 'Moon': ('moon', H), 'CreditCard': ('card', H),
  'Terminal': ('terminal', H), 'SquareTerminal': ('terminal', H), 'TerminalSquare': ('terminal', H),
  'FlaskConical': ('lab', N), 'Bug': ('bug', N),

  # git
  'GitBranch': ('git-branch', N), 'GitBranchPlus': ('git-branch', N), 'GitGraph': ('commit', H),
  'GitMerge': ('git-merge', N), 'GitPullRequest': ('pull-request', N),
  'GitPullRequestClosed': ('pull-request-closed', N), 'GitPullRequestDraft': ('pull-request-draft', N),
  'Github': ('repo', H),  # repository rows in the coding-mode picker
}

# Smith's own icon components (apps/electron/src/renderer/components/icons, packages/ui/src/components/icons)
CRAFT = {
  'PanelLeftRounded': ('sidebar', H), 'PanelRightRounded': ('sidebar-right', N),
  'SquarePenRounded': ('compose', N), 'McpIcon': ('mcp', B),
  'CraftAgentsLogo': ('app mark', B), 'CraftAgentsSymbol': ('app mark', B), 'CraftAppIcon': ('app mark', B),
  'ConnectionIcon': ('provider logos', B),
  'TodoState CircleDashed': ('circle-dashed', N), 'TodoState CalendarClock': ('scheduled', N),
  'TodoState CircleEye': ('circle-review', N), 'TodoState CircleProgress': ('circle-progress', N),
  'TodoState CircleCheckFilled': ('check-circle-filled', N), 'TodoState CircleXFilled': ('x-circle-filled', N),
  'TodoState FilterLines': ('filter', H),
  'Icon_Folder': ('folder', H), 'Icon_Home': ('today', H), 'Icon_Inbox': ('inbox', H),
}

# Icons named by string in apps/electron/src/shared/menu-schema.ts and resolved through `Icons[name]`
MENU_STRINGS = ['AppWindow', 'Bug', 'ClipboardPaste', 'Copy', 'Download', 'Eye', 'Focus', 'HelpCircle',
                'Keyboard', 'LogOut', 'Maximize2', 'Minimize2', 'PanelLeft', 'Pencil', 'Redo2',
                'RotateCcw', 'Scissors', 'SquarePen', 'TextSelect', 'Undo2', 'ZoomIn', 'ZoomOut']

if __name__ == '__main__':
    import sys
    sys.path.insert(0, sys.argv[1] if len(sys.argv) > 1 else '../../Icons')
    import lookout_icons as L
    have = set(L.ICONS)
    allmap = {**MAP, **CRAFT}
    bad = [(k, g) for k, (g, s) in allmap.items() if s == H and g not in have]
    stale = [(k, g) for k, (g, s) in allmap.items() if s == N and g in have]
    missing_menu = [m for m in MENU_STRINGS if m not in MAP]
    new = sorted({g for g, s in allmap.values() if s == N})
    print('lucide names:', len(MAP), ' craft components:', len(CRAFT))
    print('reuse:', len({g for g, s in allmap.values() if s == H}), 'glyphs  new:', len(new), 'glyphs')
    print('marked have but missing:', bad)
    print('marked new but exists:', stale)
    print('menu strings unmapped:', missing_menu)
    print('NEW:', ' '.join(new))
