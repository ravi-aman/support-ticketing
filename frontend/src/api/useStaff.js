import { useEffect, useState } from 'react';
import { api } from './client.js';

let cache = null;

/** Staff list (supervisors and agents) for assignee and collaborator pickers. */
export function useStaff() {
  const [staff, setStaff] = useState(cache || []);
  const [error, setError] = useState('');

  useEffect(() => {
    if (cache) return undefined;
    let cancelled = false;
    api('/api/auth/users')
      .then((data) => {
        cache = data.users;
        if (!cancelled) setStaff(data.users);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { staff, agents: staff.filter((u) => u.role === 'agent'), error };
}

export function clearStaffCache() {
  cache = null;
}
