# Randomiser interactions

The reel (or the 3D wheel, which the control bar switches to) and the controls
share one spin flag. Each spin owns one shuffled list,
one winning index and one completion timer. Only a settled result can be
removed. The settings dialog edits a draft independently of the reel.

| From | Action | Next state |
| --- | --- | --- |
| Empty | Randomise | Empty with a temporary hint, or settings if all choices are excluded |
| Ready | Randomise | Spinning with draw disabled |
| Result | Again | Spinning with retry and removal disabled |
| Spinning | Deadline | Result for the selected index; celebrate once |
| Result | Remove option | Ready with remaining choices, or empty |
| Any | Open settings via gear | Draft open; any current draw continues |
| Draft open | Cancel | Discard draft; keep the current reel, including a result reached while editing |
| Draft open | Save | Cancel any pending draw; ready or empty according to the saved active list |
| Ready or result | Switch between reel and wheel | Same state in the other view; the choice is saved |
| Any | Reload | Ready or empty from saved lists; no pending draw |

## Regression checks

Run `pnpm --filter @classroom-widgets/teacher e2e:widget-editing` in Chromium.
Both failures below left Randomise disabled with no completion timer:

1. Start a draw, open the gear, clear the list and save before the reel stops.
   Saving must release the controls, even when the replacement list is empty.
2. Draw the only choice, click Again, then try to remove the previous winner.
   Removal must wait for the new result. Afterward it must move the winner
   into the removed list exactly once.
