// "I came to sign in from the invite screen": kept in memory only, so after signing in the app returns there, even on a business that
// is still "Em breve" (a partner invited during the setup).
let wanted = false;

export const rememberInviteEntry = () => {
  wanted = true;
};
export const clearInviteEntry = () => {
  wanted = false;
};
export const hasInviteEntry = () => wanted;
