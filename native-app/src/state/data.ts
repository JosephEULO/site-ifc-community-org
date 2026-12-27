/** The questions screens ask, and what changes when a member does something. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Conversation, Post, ReactionKind, Room } from '@/core/types';
import { useSession } from './session';

export const useFeed = (roomId?: string) => { const { api } = useSession(); return useQuery({ queryKey: ['feed', roomId ?? ''], queryFn: () => api.feed(roomId) }); };
export function usePost(id: string, roomId?: string) { const feed = useFeed(roomId); return { ...feed, data: feed.data?.find((p) => p.id === id) }; }
export const useRooms = () => { const { api } = useSession(); return useQuery({ queryKey: ['rooms'], queryFn: api.rooms }); };
export const useMembers = (query: string) => { const { api } = useSession(); return useQuery({ queryKey: ['members', query], queryFn: () => api.members(query), placeholderData: (before) => before }); };
export function useMember(id: string) {
  const { api, viewer } = useSession();
  return useQuery({ queryKey: ['member', id], queryFn: () => (viewer?.member.id === id ? viewer.member : api.member(id)) });
}
export function useCanMessage(id: string) { const { api, viewer } = useSession(); return useQuery({ queryKey: ['can-message', id], queryFn: () => api.canMessage(id), enabled: viewer?.member.id !== id }); }
/** New words arrive when the app asks: every 20 seconds while a conversation is open. The live socket is a later step (README). */
export function useConversations(archivedToo = false) {
  const { api } = useSession();
  return useQuery({ queryKey: ['conversations'], queryFn: api.conversations, refetchInterval: api.kind === 'live' ? 60e3 : false, select: archivedToo ? undefined : current });
}
const current = (all: Conversation[]) => all.filter((c) => !c.archived);
export const useMessages = (conversationId: string | undefined) => {
  const { api } = useSession();
  return useQuery({ queryKey: ['messages', conversationId], queryFn: () => api.messages(conversationId!), enabled: !!conversationId, refetchInterval: api.kind === 'live' ? 20e3 : false });
};
export const usePrivatePicture = (path: string | undefined) => { const { api } = useSession(); return useQuery({ queryKey: ['picture', path], queryFn: () => api.privatePicture(path!), enabled: !!path, staleTime: 8 * 60e3 }); };

/** A person's words for what went wrong travel as the error's message. */
function must<T>(r: { ok: true; value: T } | { ok: false; message: string }): T { if (!r.ok) throw new Error(r.message); return r.value; }

export function useReact() {
  const { api } = useSession(); const q = useQueryClient();
  const swap = (post: Post) => q.setQueriesData<Post[]>({ queryKey: ['feed'] }, (rows) => rows?.map((p) => (p.id === post.id ? post : p)));
  return useMutation({ mutationFn: async (v: { post: Post; kind: ReactionKind }) => must(await api.react(v.post.id, v.kind)), onMutate: ({ post, kind }) => {
    const had = post.mine.includes(kind); // shown at once, put back if the service says no
    swap({ ...post, mine: had ? post.mine.filter((k) => k !== kind) : [...post.mine, kind], counts: { ...post.counts, [kind]: Math.max(0, post.counts[kind] + (had ? -1 : 1)) } });
  }, onSuccess: (after, { post }) => swap({ ...post, counts: after.counts, mine: after.mine }), onError: (_e, { post }) => swap(post) });
}
export function useComment(postId: string) {
  const { api } = useSession(); const q = useQueryClient();
  return useMutation({ mutationFn: async (body: string) => must(await api.comment(postId, body)), onSuccess: () => q.invalidateQueries({ queryKey: ['feed'] }) });
}
export function usePublish() {
  const { api } = useSession(); const q = useQueryClient();
  return useMutation({ mutationFn: async (v: { body: string; roomId?: string }) => must(await api.publish(v.body, v.roomId ?? 'members')), onSuccess: () => q.invalidateQueries({ queryKey: ['feed'] }) });
}
export function useJoin() {
  const { api } = useSession(); const q = useQueryClient();
  return useMutation({ mutationFn: async (v: { room: Room; joined: boolean }) => must(await api.setJoined(v.room.id, v.joined)), onSettled: () => Promise.all([q.invalidateQueries({ queryKey: ['rooms'] }), q.invalidateQueries({ queryKey: ['can-message'] }), q.invalidateQueries({ queryKey: ['feed'] })]) });
}
export function useSend(memberId: string) {
  const { api } = useSession(); const q = useQueryClient();
  return useMutation({ mutationFn: async (body: string) => must(await api.send(memberId, body)), onSuccess: () => Promise.all([q.invalidateQueries({ queryKey: ['messages'] }), q.invalidateQueries({ queryKey: ['conversations'] })]) });
}
export function useMarkRead() {
  const { api } = useSession(); const q = useQueryClient();
  return useMutation({ mutationFn: (conversationId: string) => api.markRead(conversationId), onSuccess: () => q.invalidateQueries({ queryKey: ['conversations'] }) });
}
