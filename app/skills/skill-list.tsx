'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { courseApi } from '../build/api';
import { NotSaved, useUnsavedWarning } from '@/lib/unsaved';

type Skill = { id: string; name: string; description: string | null; questions: number };

const input = 'w-full rounded border border-gray-300 bg-surface px-3 py-2';
const btn = 'min-h-11 rounded border border-gray-300 px-3 py-2 text-sm hover:bg-gray-50 disabled:opacity-50';
const primary = 'min-h-11 rounded bg-brand px-4 py-2 text-sm font-medium text-brand-fg hover:opacity-90 disabled:opacity-50';

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function run(body: Record<string, unknown>, done: string) {
    setBusy(true);
    setMsg(null);
    const res = await courseApi(body);
    setBusy(false);
    setMsg(res.ok ? { ok: true, text: done } : { ok: false, text: res.error! });
    if (res.ok) router.refresh();
    return res.ok;
  }
  return { busy, msg, run };
}

function Msg({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  return (
    <p role={msg.ok ? 'status' : 'alert'} className={`text-sm ${msg.ok ? 'text-green-800' : 'text-red-700'}`}>
      {msg.text}
    </p>
  );
}

export function SkillList({ skills }: { skills: Skill[] }) {
  const [name, setName] = useState('');
  const add = useAction();

  return (
    <section className="space-y-4 rounded-xl border border-gray-200 p-4">
      <h2 className="font-semibold">Skills</h2>
      {skills.length === 0 && (
        <p className="text-sm text-gray-600">
          No skills yet. Add a few broad ones, like &quot;Asking questions first&quot; or &quot;Product knowledge&quot;. Five
          to ten is plenty. Skills named in a question maker file are added here automatically when you import it.
        </p>
      )}
      <ul className="space-y-3">
        {skills.map((s) => (
          <SkillRow key={s.id} skill={s} />
        ))}
      </ul>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await add.run({ action: 'skill.create', name }, 'Skill added.')) setName('');
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          placeholder="New skill, for example: Handling price objections"
          aria-label="New skill name"
          className={`${input} min-w-0 flex-1`}
        />
        <button type="submit" disabled={add.busy || !name.trim()} className={primary}>
          Add skill
        </button>
      </form>
      <Msg msg={add.msg} />
    </section>
  );
}

function SkillRow({ skill }: { skill: Skill }) {
  const [name, setName] = useState(skill.name);
  const [description, setDescription] = useState(skill.description ?? '');
  const save = useAction();
  const dirty = name !== skill.name || description !== (skill.description ?? '');
  useUnsavedWarning(dirty);

  return (
    <li className="space-y-2 rounded border border-gray-200 p-3">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-gray-600">Name</span>
          <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className={input} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-gray-600">What it covers (optional, admins only)</span>
          <input value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} className={input} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={save.busy || !dirty || !name.trim()}
          className={primary}
          onClick={() => save.run({ action: 'skill.update', id: skill.id, name, description }, 'Saved.')}
        >
          Save
        </button>
        <NotSaved dirty={dirty} />
        <span className="text-sm text-gray-600">
          {skill.questions} question{skill.questions === 1 ? '' : 's'}
        </span>
        <button
          type="button"
          disabled={save.busy}
          className={`${btn} ml-auto text-red-700`}
          onClick={() => {
            const warn = skill.questions
              ? ` ${skill.questions} question${skill.questions === 1 ? '' : 's'} will have no skill, and answers to them stop counting towards mastery.`
              : '';
            if (confirm(`Delete the skill "${skill.name}"?${warn}`)) save.run({ action: 'skill.delete', id: skill.id }, 'Deleted.');
          }}
        >
          Delete
        </button>
      </div>
      {!dirty && <Msg msg={save.msg} />}
    </li>
  );
}
