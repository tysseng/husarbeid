import { LogOut, Plus, Pencil, QrCode, UserPlus } from "lucide-react";
import type { FamilyState } from "./types";
import { Avatar, Button, Card, EmptyState } from "./ui";

interface UserAdminViewProps {
  family: FamilyState;
  parentName: string;
  onEditParent: () => void;
  onAddChild: () => void;
  onEditChild: (child: FamilyState["children"][number]) => void;
  onLogoutChild: (child: FamilyState["children"][number]) => void;
  onGenerateChildLogin: (child: FamilyState["children"][number]) => void;
  onInviteParent: () => void;
  onJoinFamily: () => void;
  onLeaveFamily: () => void;
  onCreateChildAccount: (child: FamilyState["children"][number]) => void;
  accountActionPending: boolean;
  joinBlockedReason?: string;
  isInSharedFamily: boolean;
}

export function UserAdminView({
  family,
  parentName,
  onEditParent,
  onAddChild,
  onEditChild,
  onLogoutChild,
  onGenerateChildLogin,
  onInviteParent,
  onJoinFamily,
  onLeaveFamily,
  onCreateChildAccount,
  accountActionPending,
  joinBlockedReason,
  isInSharedFamily,
}: UserAdminViewProps) {
  return (
    <>
      <div className="parent-heading"><div><h1>Brukere</h1><p>Administrer barn og del familien med en annen voksen.</p></div></div>

      <section className="section-block parent-section">
        <div className="section-heading"><h2>Deg</h2></div>
        <Card className="parent-profile-row">
          <div><strong>{parentName || "Navn ikke angitt"}</strong><small>Navnet vises i Husvenn.</small></div>
          <Button variant="soft" onClick={onEditParent}><Pencil size={15} /> Rediger</Button>
        </Card>
        <div className="parent-section">
          {isInSharedFamily ? (
            <Card className="family-sharing-card">
              <h3>Familien din</h3>
              <p>Du er koblet til en annen voksens familie. Familiens data blir ikke slettet hvis du kobler fra.</p>
              <Button variant="soft" disabled={accountActionPending} onClick={onLeaveFamily}><LogOut size={16} /> Koble fra familie</Button>
            </Card>
          ) : (
            <Card className="family-sharing-card">
              <h3>Bli med i en familie</h3>
              <p>Har du fått en invitasjonskode? Bruk den for å bli med i familien.</p>
              {joinBlockedReason && <p id="join-blocked-reason">{joinBlockedReason}</p>}
              <Button variant="soft" disabled={accountActionPending || Boolean(joinBlockedReason)} aria-describedby={joinBlockedReason ? "join-blocked-reason" : undefined} onClick={onJoinFamily}>Jeg har en kode</Button>
            </Card>
          )}
        </div>
      </section>

      <section className="section-block parent-section">
        <div className="section-heading"><h2>Barn</h2><Button onClick={onAddChild}><Plus size={16} /> Legg til barn</Button></div>
        {family.children.length ? (
          <Card className="child-account-list">
            {family.children.map((child) => (
              <div className="child-account-row" key={child.id}>
                <div className="child-account-info">
                  <Avatar emoji={child.emoji} color={child.color} small />
                  <div className="child-account-copy">
                    <strong>{child.name}</strong>
                    <small>{child.email ?? "Ingen e-postkonto tilknyttet"}</small>
                  </div>
                </div>
                <Button variant="soft" onClick={() => onEditChild(child)}><Pencil size={15} /> Rediger</Button>
                {child.authUid ? (
                  <>
                    <Button variant="soft" disabled={accountActionPending} onClick={() => onGenerateChildLogin(child)}><QrCode size={15} /> Vis QR-kode</Button>
                    <Button variant="soft" disabled={accountActionPending} onClick={() => onLogoutChild(child)}><LogOut size={15} /> Logg ut</Button>
                  </>
                ) : (
                  <Button variant="soft" disabled={accountActionPending} onClick={() => onCreateChildAccount(child)}><Plus size={15} /> Opprett konto</Button>
                )}
              </div>
            ))}
          </Card>
        ) : <Card><EmptyState icon="👨‍👩‍👧‍👦" title="Ingen barn lagt til" detail="Legg til et barn for å komme i gang." /></Card>}
      </section>

      <section className="section-block parent-section">
        <div className="section-heading"><h2>Andre voksne</h2></div>
        <div className="family-sharing-grid">
          <Card className="family-sharing-card">
            <h3>Inviter en voksen</h3>
            <p>Lag en kode som en annen voksen kan bruke for å få tilgang til familien.</p>
            <Button onClick={onInviteParent}><UserPlus size={16} /> Inviter en voksen</Button>
          </Card>
        </div>
      </section>
    </>
  );
}
