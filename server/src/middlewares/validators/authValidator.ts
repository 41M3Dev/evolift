// Les règles des comptes sont partagées avec les formulaires du front (shared/src/schema.ts).
export {
    changePasswordSchema as validatePassword,
    deleteAccountSchema as validateDeleteAccount,
    loginSchema as validateLogin,
    registerSchema as validateRegister,
    updateProfileSchema as validateProfile,
} from '@korvyxa/shared';
