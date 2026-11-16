/** Set or change where a member is based: their own, or a moderator's correction (which goes in the Audit log). */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { getMemberPlace, placeProblems, saveMemberPlace } from '@/core/location';
import { Button } from '@/design-system';
import { AdminDialog } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { LocationPicker, type PickedPlace } from './LocationPicker';

export function LocationDialog({ memberId, memberName, onClose, onSaved }: { memberId: string; memberName?: string; onClose: () => void; onSaved?: (line: string) => void }) {
  const { viewer } = useViewer();
  const own = viewer.member?.id === memberId;
  const { data: current, isLoading } = useQuery({ queryKey: ['member-place', memberId, viewer.member?.id], queryFn: () => getMemberPlace(viewer, memberId) });
  const [picked, setPicked] = useState<PickedPlace | null | undefined>(undefined);
  const [shown, setShown] = useState<string[]>([]);
  const value = picked === undefined ? (current ? { place: current, fromList: current.fromList } : null) : picked;
  const save = useAdminMutation((p: PickedPlace) => saveMemberPlace(viewer, memberId, p.place, p.fromList), (line) => { onSaved?.(line); onClose(); });
  return (
    <AdminDialog
      title={own ? 'Where are you based?' : `Correct ${memberName ?? 'this member'}’s location`}
      description={own ? 'Pick your city, or choose “My town isn’t listed”. Your profile shows only city and state or region, and only if you show your location in Settings.' : 'The change is noted in the Audit log with your name.'}
      onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => {
        e.preventDefault();
        const problems = placeProblems(value?.place);
        if (problems.length || !value) return setShown(problems);
        setShown([]);
        save.run(value);
      }}>
        {!isLoading && <LocationPicker value={value} onChange={(p) => { setPicked(p); setShown([]); }} error={[...shown, ...save.errors][0]} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={save.pending}>Save location</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
