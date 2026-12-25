# render hunt 2026-12-25T02:11:24.658Z
opts: {"builds":[{"name":"base","dir":"/tmp/cc-build-base"},{"name":"after","dir":"/tmp/cc-build-after"}],"n":[10,60],"cpu":[4],"runs":5,"scen":["focus","drag","resize"],"heavy":0,"students":200,"history":0,"spreadMs":2000,"out":"/home/user/workspace/repo/.amp/in/orb-backup/cc/ab2","tickMs":10000,"port":4501,"running":false}

## focus|n10|cpu4
| metric | base | after |
|---|---|---|
| wallMs | 2732 [5] | 2184 [5] |
| commits | 25.0 [5] | 28.0 [5] |
| renders | 2064 [5] | 739 [5] |
| mounts | 42.0 [5] | 42.0 [5] |
| scriptMs | 610 [5] | 386 [5] |
| taskMs | 2350 [5] | 1649 [5] |
| layoutMs | 110 [5] | 92.5 [5] |
| styleMs | 924 [5] | 377 [5] |
| layouts | 51.0 [5] | 53.0 [5] |
| stringifyCalls | 62.0 [5] | 23.0 [5] |
| stringifyKB | 85.7 [5] | 89.3 [5] |
| stringifyMs | 4.7 [5] | 3.7 [5] |
| bigStringify | 0.0 [5] | 0.0 [5] |
| lsWrites | 2.0 [5] | 3.0 [5] |
| lsKB | 8.2 [5] | 12.4 [5] |
| longTasks | 15.0 [5] | 10.0 [5] |
| longTaskMs | 1689 [5] | 1017 [5] |
| frames | 44.0 [5] | 53.0 [5] |
| frameP50 | 16.7 [5] | 16.7 [5] |
| frameP95 | 217 [5] | 150 [5] |
| frameMax | 350 [5] | 250 [5] |
| framesOver50 | 11.0 [5] | 9.0 [5] |
| top renders (base, run0) | IconBase:322, FaTrash:139, Draggable:120, DraggableCore:120, Resizable2:120, WidgetWrapper:114, Rnd2:114, WidgetActions:114, WidgetRenderer:110, ErrorBoundary:110, CanvasWidgetRenderer:100, WidgetControlBar:67, FaVolumeXmark:61, Timer:35, TimerControlBar:35, FaPlus:25, TrashZone:25, TaskCue:23, Randomiser:22, SlotMachine:22, RandomiserControlBar:22, FaDice:22, FaGear:22, WidgetList:10, List:10, DndContext2:10, SortableContext:10, RestoreFocus:10, Accessibility:10, HiddenText:10, LiveRegion:10, ListControlBar:10, TrafficLight:10, TextBanner:10, HudGroupButton:10, HudProximityProvider:5, TopControls:5, WorkspaceSwitcher:5, FaFolder:5, FaChevronDown:5, VolumeControl:5, FaVolumeHigh:5, FaWifi:5, HudButtonGroup:5, FaMinus:5, HudButton:5, FaExpand:5, BottomBar:5, LaunchpadIcon:5, StackedStickersIcon:5, CustomStar:5, CustomHeart:5, CustomThumbsUp:5, FaBars:5, FaVolumeLow:3, FaComments:3, FaUser:3, FaPeopleGroup:3, FaMugHot:3, FaBroom:3 |
| top renders (after, run0) | IconBase:138, FaTrash:67, Draggable:47, DraggableCore:47, Resizable2:47, WidgetWrapper:41, Rnd2:41, WidgetActions:41, TrashZone:26, WidgetRenderer:19, ErrorBoundary:19, FaVolumeXmark:15, WidgetControlBar:14, HudGroupButton:12, Timer:10, TimerControlBar:10, HudProximityProvider:6, TopControls:6, WorkspaceSwitcher:6, FaFolder:6, FaChevronDown:6, VolumeControl:6, FaVolumeHigh:6, FaWifi:6, HudButtonGroup:6, FaMinus:6, FaPlus:6, HudButton:6, FaExpand:6, BottomBar:6, LaunchpadIcon:6, StackedStickersIcon:6, CustomStar:6, CustomHeart:6, CustomThumbsUp:6, FaBars:6, TaskCue:5, Randomiser:4, SlotMachine:4, RandomiserControlBar:4, FaDice:4, FaGear:4 |

## drag|n10|cpu4
| metric | base | after |
|---|---|---|
| wallMs | 5322 [5] | 4799 [5] |
| commits | 64.0 [5] | 64.0 [5] |
| renders | 453 [5] | 284 [5] |
| mounts | 14.0 [5] | 14.0 [5] |
| scriptMs | 745 [5] | 381 [5] |
| taskMs | 3924 [5] | 3231 [5] |
| layoutMs | 20.0 [5] | 16.2 [5] |
| styleMs | 684 [5] | 387 [5] |
| layouts | 10.0 [5] | 12.0 [5] |
| stringifyCalls | 8.0 [5] | 4.0 [5] |
| stringifyKB | 16.0 [5] | 15.9 [5] |
| stringifyMs | 0.2 [5] | 0.4 [5] |
| bigStringify | 0.0 [5] | 0.0 [5] |
| lsWrites | 2.0 [5] | 2.0 [5] |
| lsKB | 8.2 [5] | 8.2 [5] |
| longTasks | 7.0 [5] | 7.0 [5] |
| longTaskMs | 954 [5] | 665 [5] |
| frames | 219 [5] | 214 [5] |
| frameP50 | 16.7 [5] | 16.7 [5] |
| frameP95 | 66.7 [5] | 50.0 [5] |
| frameMax | 367 [5] | 167 [5] |
| framesOver50 | 7.0 [5] | 8.0 [5] |
| top renders (base, run0) | Draggable:73, DraggableCore:73, Resizable2:73, IconBase:51, FaTrash:16, WidgetWrapper:12, Rnd2:12, WidgetActions:12, WidgetRenderer:11, ErrorBoundary:11, CanvasWidgetRenderer:10, FaVolumeXmark:7, WidgetControlBar:6, HudGroupButton:4, FaPlus:4, TrashZone:4, Timer:3, TimerControlBar:3, TaskCue:3, HudProximityProvider:2, TopControls:2, WorkspaceSwitcher:2, FaFolder:2, FaChevronDown:2, VolumeControl:2, FaVolumeHigh:2, FaWifi:2, HudButtonGroup:2, FaMinus:2, HudButton:2, FaExpand:2, BottomBar:2, LaunchpadIcon:2, StackedStickersIcon:2, CustomStar:2, CustomHeart:2, CustomThumbsUp:2, FaBars:2, Randomiser:2, SlotMachine:2, RandomiserControlBar:2, FaDice:2, FaGear:2, WidgetList:1, List:1, DndContext2:1, SortableContext:1, RestoreFocus:1, Accessibility:1, HiddenText:1, LiveRegion:1, ListControlBar:1, TrafficLight:1, TextBanner:1, FaVolumeLow:1, FaComments:1, FaUser:1, FaPeopleGroup:1, FaMugHot:1, FaBroom:1 |
| top renders (after, run0) | Draggable:64, DraggableCore:64, Resizable2:64, IconBase:24, FaTrash:7, TrashZone:4, HudGroupButton:4, WidgetWrapper:3, Rnd2:3, WidgetActions:3, HudProximityProvider:2, TopControls:2, WorkspaceSwitcher:2, FaFolder:2, FaChevronDown:2, VolumeControl:2, FaVolumeHigh:2, FaWifi:2, HudButtonGroup:2, FaMinus:2, FaPlus:2, HudButton:2, FaExpand:2, BottomBar:2, LaunchpadIcon:2, StackedStickersIcon:2, CustomStar:2, CustomHeart:2, CustomThumbsUp:2, FaBars:2, WidgetRenderer:1, ErrorBoundary:1, TaskCue:1, FaVolumeXmark:1 |

## resize|n10|cpu4
| metric | base | after |
|---|---|---|
| wallMs | 3139 [5] | 2938 [5] |
| commits | 7.0 [5] | 8.0 [5] |
| renders | 251 [5] | 95.0 [5] |
| mounts | 14.0 [5] | 14.0 [5] |
| scriptMs | 373 [5] | 292 [5] |
| taskMs | 2024 [5] | 1789 [5] |
| layoutMs | 80.6 [5] | 76.3 [5] |
| styleMs | 263 [5] | 354 [5] |
| layouts | 96.0 [5] | 96.0 [5] |
| stringifyCalls | 9.0 [5] | 5.0 [5] |
| stringifyKB | 19.8 [5] | 19.8 [5] |
| stringifyMs | 1.0 [5] | 0.1 [5] |
| bigStringify | 0.0 [5] | 0.0 [5] |
| lsWrites | 2.0 [5] | 2.0 [5] |
| lsKB | 8.2 [5] | 8.2 [5] |
| longTasks | 6.0 [5] | 5.0 [5] |
| longTaskMs | 597 [5] | 683 [5] |
| frames | 130 [5] | 128 [5] |
| frameP50 | 16.7 [5] | 16.7 [5] |
| frameP95 | 50.0 [5] | 50.0 [5] |
| frameMax | 183 [5] | 233 [5] |
| framesOver50 | 6.0 [5] | 5.0 [5] |
| top renders (base, run0) | IconBase:42, Resizable2:16, Draggable:15, DraggableCore:15, FaTrash:15, WidgetWrapper:14, Rnd2:14, WidgetActions:14, WidgetRenderer:11, ErrorBoundary:11, CanvasWidgetRenderer:10, FaVolumeXmark:7, WidgetControlBar:6, Timer:3, TimerControlBar:3, FaPlus:3, TaskCue:3, Randomiser:2, SlotMachine:2, RandomiserControlBar:2, FaDice:2, FaGear:2, HudGroupButton:2, WidgetList:1, List:1, DndContext2:1, SortableContext:1, RestoreFocus:1, Accessibility:1, HiddenText:1, LiveRegion:1, ListControlBar:1, TrafficLight:1, TextBanner:1, HudProximityProvider:1, TopControls:1, WorkspaceSwitcher:1, FaFolder:1, FaChevronDown:1, VolumeControl:1, FaVolumeHigh:1, FaWifi:1, HudButtonGroup:1, FaMinus:1, HudButton:1, FaExpand:1, BottomBar:1, TrashZone:1, LaunchpadIcon:1, StackedStickersIcon:1, CustomStar:1, CustomHeart:1, CustomThumbsUp:1, FaBars:1, FaVolumeLow:1, FaComments:1, FaUser:1, FaPeopleGroup:1, FaMugHot:1, FaBroom:1 |
| top renders (after, run0) | IconBase:16, Resizable2:7, Draggable:6, DraggableCore:6, FaTrash:6, WidgetWrapper:5, Rnd2:5, WidgetActions:5, WidgetRenderer:2, ErrorBoundary:2, TaskCue:2, FaVolumeXmark:2, HudGroupButton:2, HudProximityProvider:1, TopControls:1, WorkspaceSwitcher:1, FaFolder:1, FaChevronDown:1, VolumeControl:1, FaVolumeHigh:1, FaWifi:1, HudButtonGroup:1, FaMinus:1, FaPlus:1, HudButton:1, FaExpand:1, BottomBar:1, TrashZone:1, LaunchpadIcon:1, StackedStickersIcon:1, CustomStar:1, CustomHeart:1, CustomThumbsUp:1, FaBars:1, Clock:1 |

## focus|n60|cpu4
| metric | base | after |
|---|---|---|
| wallMs | 6804 [5] | 2848 [5] |
| commits | 22.0 [5] | 23.0 [5] |
| renders | 10055 [5] | 540 [5] |
| mounts | 42.0 [5] | 42.0 [5] |
| scriptMs | 1921 [5] | 462 [5] |
| taskMs | 6576 [5] | 2585 [5] |
| layoutMs | 137 [5] | 222 [5] |
| styleMs | 3138 [5] | 439 [5] |
| layouts | 44.0 [5] | 46.0 [5] |
| stringifyCalls | 421 [5] | 22.0 [5] |
| stringifyKB | 385 [5] | 397 [5] |
| stringifyMs | 18.4 [5] | 25.4 [5] |
| bigStringify | 21.0 [5] | 22.0 [5] |
| lsWrites | 1.0 [5] | 2.0 [5] |
| lsKB | 18.3 [5] | 36.6 [5] |
| longTasks | 20.0 [5] | 17.0 [5] |
| longTaskMs | 6310 [5] | 2187 [5] |
| frames | 26.0 [5] | 33.0 [5] |
| frameP50 | 83.3 [5] | 33.3 [5] |
| frameP95 | 917 [5] | 300 [5] |
| frameMax | 1100 [5] | 417 [5] |
| framesOver50 | 11.0 [5] | 13.0 [5] |
| top renders (base, run0) | IconBase:1285, FaTrash:636, Draggable:617, DraggableCore:617, Resizable2:617, WidgetWrapper:614, Rnd2:614, WidgetActions:614, WidgetRenderer:610, ErrorBoundary:610, CanvasWidgetRenderer:600, WidgetControlBar:317, FaVolumeXmark:221, FaPlus:192, Timer:115, TimerControlBar:115, TaskCue:103, Randomiser:102, SlotMachine:102, RandomiserControlBar:102, FaDice:102, FaGear:102, List:100, DndContext2:100, SortableContext:100, RestoreFocus:100, Accessibility:100, HiddenText:100, LiveRegion:100, ListControlBar:100, TrafficLight:100, TextBanner:90, TrashZone:22, WidgetList:10, HudGroupButton:4, FaVolumeLow:3, FaComments:3, FaUser:3, FaPeopleGroup:3, FaMugHot:3, FaBroom:3, HudProximityProvider:2, TopControls:2, WorkspaceSwitcher:2, FaFolder:2, FaChevronDown:2, VolumeControl:2, FaVolumeHigh:2, FaWifi:2, HudButtonGroup:2, FaMinus:2, HudButton:2, FaExpand:2, BottomBar:2, LaunchpadIcon:2, StackedStickersIcon:2, CustomStar:2, CustomHeart:2, CustomThumbsUp:2, FaBars:2 |
| top renders (after, run0) | IconBase:112, FaTrash:57, Draggable:38, DraggableCore:38, Resizable2:38, WidgetWrapper:33, Rnd2:33, WidgetActions:33, TrashZone:24, WidgetRenderer:19, ErrorBoundary:19, FaVolumeXmark:15, WidgetControlBar:14, Timer:10, TimerControlBar:10, HudGroupButton:8, TaskCue:5, HudProximityProvider:4, TopControls:4, WorkspaceSwitcher:4, FaFolder:4, FaChevronDown:4, VolumeControl:4, FaVolumeHigh:4, FaWifi:4, HudButtonGroup:4, FaMinus:4, FaPlus:4, HudButton:4, FaExpand:4, BottomBar:4, LaunchpadIcon:4, StackedStickersIcon:4, CustomStar:4, CustomHeart:4, CustomThumbsUp:4, FaBars:4, Randomiser:4, SlotMachine:4, RandomiserControlBar:4, FaDice:4, FaGear:4 |

## drag|n60|cpu4
| metric | base | after |
|---|---|---|
| wallMs | 5483 [5] | 5650 [5] |
| commits | 64.0 [5] | 64.0 [5] |
| renders | 1263 [5] | 284 [5] |
| mounts | 14.0 [5] | 14.0 [5] |
| scriptMs | 483 [5] | 383 [5] |
| taskMs | 4563 [5] | 4663 [5] |
| layoutMs | 20.6 [5] | 15.5 [5] |
| styleMs | 619 [5] | 476 [5] |
| layouts | 8.0 [5] | 9.0 [5] |
| stringifyCalls | 44.0 [5] | 4.0 [5] |
| stringifyKB | 73.3 [5] | 72.7 [5] |
| stringifyMs | 2.7 [5] | 0.7 [5] |
| bigStringify | 4.0 [5] | 4.0 [5] |
| lsWrites | 2.0 [5] | 2.0 [5] |
| lsKB | 36.6 [5] | 36.6 [5] |
| longTasks | 17.0 [5] | 23.0 [5] |
| longTaskMs | 1708 [5] | 1850 [5] |
| frames | 181 [5] | 216 [5] |
| frameP50 | 16.7 [5] | 16.7 [5] |
| frameP95 | 66.7 [5] | 50.1 [5] |
| frameMax | 533 [5] | 350 [5] |
| framesOver50 | 10.0 [5] | 14.0 [5] |
| top renders (base, run0) | IconBase:150, Draggable:123, DraggableCore:123, Resizable2:123, FaTrash:66, WidgetWrapper:62, Rnd2:62, WidgetActions:62, WidgetRenderer:61, ErrorBoundary:61, CanvasWidgetRenderer:60, WidgetControlBar:31, FaVolumeXmark:23, FaPlus:21, Timer:11, TimerControlBar:11, TaskCue:11, Randomiser:10, SlotMachine:10, RandomiserControlBar:10, FaDice:10, FaGear:10, List:10, DndContext2:10, SortableContext:10, RestoreFocus:10, Accessibility:10, HiddenText:10, LiveRegion:10, ListControlBar:10, TrafficLight:10, TextBanner:9, HudGroupButton:4, TrashZone:4, HudProximityProvider:2, TopControls:2, WorkspaceSwitcher:2, FaFolder:2, FaChevronDown:2, VolumeControl:2, FaVolumeHigh:2, FaWifi:2, HudButtonGroup:2, FaMinus:2, HudButton:2, FaExpand:2, BottomBar:2, LaunchpadIcon:2, StackedStickersIcon:2, CustomStar:2, CustomHeart:2, CustomThumbsUp:2, FaBars:2, WidgetList:1, FaVolumeLow:1, FaComments:1, FaUser:1, FaPeopleGroup:1, FaMugHot:1, FaBroom:1 |
| top renders (after, run0) | Draggable:64, DraggableCore:64, Resizable2:64, IconBase:24, FaTrash:7, TrashZone:4, HudGroupButton:4, WidgetWrapper:3, Rnd2:3, WidgetActions:3, HudProximityProvider:2, TopControls:2, WorkspaceSwitcher:2, FaFolder:2, FaChevronDown:2, VolumeControl:2, FaVolumeHigh:2, FaWifi:2, HudButtonGroup:2, FaMinus:2, FaPlus:2, HudButton:2, FaExpand:2, BottomBar:2, LaunchpadIcon:2, StackedStickersIcon:2, CustomStar:2, CustomHeart:2, CustomThumbsUp:2, FaBars:2, WidgetRenderer:1, ErrorBoundary:1, TaskCue:1, FaVolumeXmark:1 |

## resize|n60|cpu4
| metric | base | after |
|---|---|---|
| wallMs | 4318 [5] | 4128 [5] |
| commits | 8.0 [5] | 8.0 [5] |
| renders | 1061 [5] | 95.0 [5] |
| mounts | 14.0 [5] | 14.0 [5] |
| scriptMs | 407 [5] | 272 [5] |
| taskMs | 3377 [5] | 2875 [5] |
| layoutMs | 96.7 [5] | 102 [5] |
| styleMs | 424 [5] | 542 [5] |
| layouts | 95.0 [5] | 96.0 [5] |
| stringifyCalls | 45.0 [5] | 5.0 [5] |
| stringifyKB | 91.3 [5] | 90.7 [5] |
| stringifyMs | 3.6 [5] | 1.2 [5] |
| bigStringify | 5.0 [5] | 5.0 [5] |
| lsWrites | 2.0 [5] | 2.0 [5] |
| lsKB | 36.6 [5] | 36.6 [5] |
| longTasks | 10.0 [5] | 10.0 [5] |
| longTaskMs | 1566 [5] | 1436 [5] |
| frames | 149 [5] | 150 [5] |
| frameP50 | 16.7 [5] | 16.7 [5] |
| frameP95 | 66.6 [5] | 66.7 [5] |
| frameMax | 483 [5] | 333 [5] |
| framesOver50 | 10.0 [5] | 11.0 [5] |
| top renders (base, run0) | IconBase:141, Resizable2:66, Draggable:65, DraggableCore:65, FaTrash:65, WidgetWrapper:64, Rnd2:64, WidgetActions:64, WidgetRenderer:61, ErrorBoundary:61, CanvasWidgetRenderer:60, WidgetControlBar:31, FaVolumeXmark:23, FaPlus:20, Timer:11, TimerControlBar:11, TaskCue:11, Randomiser:10, SlotMachine:10, RandomiserControlBar:10, FaDice:10, FaGear:10, List:10, DndContext2:10, SortableContext:10, RestoreFocus:10, Accessibility:10, HiddenText:10, LiveRegion:10, ListControlBar:10, TrafficLight:10, TextBanner:9, HudGroupButton:2, WidgetList:1, HudProximityProvider:1, TopControls:1, WorkspaceSwitcher:1, FaFolder:1, FaChevronDown:1, VolumeControl:1, FaVolumeHigh:1, FaWifi:1, HudButtonGroup:1, FaMinus:1, HudButton:1, FaExpand:1, BottomBar:1, TrashZone:1, LaunchpadIcon:1, StackedStickersIcon:1, CustomStar:1, CustomHeart:1, CustomThumbsUp:1, FaBars:1, FaVolumeLow:1, FaComments:1, FaUser:1, FaPeopleGroup:1, FaMugHot:1, FaBroom:1 |
| top renders (after, run0) | IconBase:17, Resizable2:8, Draggable:7, DraggableCore:7, FaTrash:7, WidgetWrapper:6, Rnd2:6, WidgetActions:6, WidgetRenderer:2, ErrorBoundary:2, TaskCue:2, FaVolumeXmark:2, HudGroupButton:2, HudProximityProvider:1, TopControls:1, WorkspaceSwitcher:1, FaFolder:1, FaChevronDown:1, VolumeControl:1, FaVolumeHigh:1, FaWifi:1, HudButtonGroup:1, FaMinus:1, FaPlus:1, HudButton:1, FaExpand:1, BottomBar:1, TrashZone:1, LaunchpadIcon:1, StackedStickersIcon:1, CustomStar:1, CustomHeart:1, CustomThumbsUp:1, FaBars:1 |
