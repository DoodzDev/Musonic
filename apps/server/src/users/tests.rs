use super::*;

fn users(legacy: bool) -> Users {
    Users::new(Db::memory().unwrap(), SecretBox::from_key(&[1; 32]), legacy)
}

#[test]
fn md5_matches_subsonic_tokens() {
    // Example from the Subsonic API documentation: password "sesame", salt "c19b2d".
    assert_eq!(md5_hex("sesamec19b2d"), "26719a1196d2a940705a59634eb18eab");
}

#[tokio::test]
async fn creates_accounts_and_checks_passwords() {
    let u = users(true);
    let admin = u.create("Doodz", "correct horse", true).await.unwrap();
    assert!(admin.is_admin);
    assert!(
        u.create("doodz", "another one", false).await.is_err(),
        "names ignore case"
    );
    assert!(
        u.create("short", "1234567", false).await.is_err(),
        "password too short"
    );
    assert!(u.create("  ", "long enough", false).await.is_err());

    assert_eq!(
        u.check_password("DOODZ", "correct horse")
            .await
            .unwrap()
            .unwrap()
            .id,
        admin.id
    );
    assert_eq!(
        u.check_password("Doodz", "wrong")
            .await
            .unwrap()
            .unwrap_err(),
        AuthError::WrongCredentials
    );
    assert_eq!(
        u.check_password("nobody", "x").await.unwrap().unwrap_err(),
        AuthError::WrongCredentials
    );
    assert!(
        u.get(&admin.id)
            .await
            .unwrap()
            .unwrap()
            .last_login_at
            .is_some()
    );

    // The stored hash is argon2, never the password.
    let stored: String =
        u.db.call(|c| Ok(c.query_row("SELECT password_hash FROM user", [], |r| r.get(0))?))
            .await
            .unwrap();
    assert!(stored.starts_with("$argon2id$") && !stored.contains("correct horse"));
}

#[tokio::test]
async fn legacy_token_auth_follows_the_setting() {
    let on = users(true);
    on.create("doodz", "correct horse", false).await.unwrap();
    let token = md5_hex("correct horsec19b2d");
    assert!(
        on.check_token("doodz", &token, "c19b2d")
            .await
            .unwrap()
            .is_ok()
    );
    assert!(
        on.check_token("doodz", &token.to_uppercase(), "c19b2d")
            .await
            .unwrap()
            .is_ok()
    );
    assert_eq!(
        on.check_token("doodz", &token, "other")
            .await
            .unwrap()
            .unwrap_err(),
        AuthError::WrongCredentials
    );

    let off = users(false);
    off.create("doodz", "correct horse", false).await.unwrap();
    assert_eq!(
        off.check_token("doodz", &token, "c19b2d")
            .await
            .unwrap()
            .unwrap_err(),
        AuthError::TokenAuthUnavailable
    );
    let kept: Option<String> = off
        .db
        .call(|c| Ok(c.query_row("SELECT legacy_password_enc FROM user", [], |r| r.get(0))?))
        .await
        .unwrap();
    assert!(kept.is_none(), "nothing reversible stored when disabled");
}

#[tokio::test]
async fn api_keys_are_shown_once_and_revocable() {
    let u = users(false);
    let user = u.create("doodz", "correct horse", false).await.unwrap();
    let (info, key) = u.create_api_key(&user.id, "Pixel 10").await.unwrap();
    assert!(key.starts_with(API_KEY_PREFIX) && key.len() > 40);
    assert_eq!(u.check_api_key(&key).await.unwrap().unwrap().id, user.id);
    assert!(
        u.api_keys(&user.id).await.unwrap()[0]
            .last_used_at
            .is_some()
    );
    assert_eq!(
        u.check_api_key("msk_nope").await.unwrap().unwrap_err(),
        AuthError::InvalidApiKey
    );

    assert!(u.revoke_api_key(&user.id, &info.id).await.unwrap());
    assert!(u.check_api_key(&key).await.unwrap().is_err());
    assert!(u.api_keys(&user.id).await.unwrap().is_empty());
}

#[tokio::test]
async fn sessions_end_with_a_new_password() {
    let u = users(false);
    let user = u.create("doodz", "correct horse", false).await.unwrap();
    let token = u.create_session(&user.id).await.unwrap();
    assert_eq!(u.check_session(&token).await.unwrap().unwrap().id, user.id);
    u.set_password(&user.id, "battery staple").await.unwrap();
    assert!(u.check_session(&token).await.unwrap().is_none());
    assert!(
        u.check_password("doodz", "battery staple")
            .await
            .unwrap()
            .is_ok()
    );

    let t2 = u.create_session(&user.id).await.unwrap();
    u.end_session(&t2).await.unwrap();
    assert!(u.check_session(&t2).await.unwrap().is_none());
}

#[tokio::test]
async fn the_last_admin_cannot_be_deleted() {
    let u = users(false);
    let a = u.create("admin", "correct horse", true).await.unwrap();
    let b = u.create("guest", "correct horse", false).await.unwrap();
    assert!(u.delete(&a.id).await.is_err());
    assert!(u.delete(&b.id).await.unwrap());
    assert_eq!(u.count().await.unwrap(), 1);
}

#[tokio::test]
async fn a_checked_password_is_remembered_until_it_changes() {
    let u = users(false);
    let user = u.create("ana", "first password", false).await.unwrap();
    let ok = |r: Result<Result<User, AuthError>>| r.unwrap().is_ok();
    assert!(ok(u.check_password("ana", "first password").await));
    assert!(u.verified.knows(
        &user.id,
        &u.credentials("ana").await.unwrap().unwrap().1,
        "first password"
    ));
    assert!(
        ok(u.check_password("ana", "first password").await),
        "remembered"
    );
    assert!(
        !ok(u.check_password("ana", "first passwor").await),
        "another password is still checked"
    );
    u.set_password(&user.id, "second password").await.unwrap();
    assert!(
        !ok(u.check_password("ana", "first password").await),
        "the old password no longer works"
    );
    assert!(ok(u.check_password("ana", "second password").await));
}

/// An unknown account costs the same password check as a real one; that check must not run
/// on the thread serving requests (a flood of sign-in attempts froze every other request).
#[tokio::test]
async fn unknown_accounts_are_checked_off_the_request_thread() {
    let u = users(false);
    let check = u.check_password("nobody", "some password");
    // On this single-threaded runtime, a check done in place would finish before the
    // timeout is even looked at.
    let in_place = tokio::time::timeout(std::time::Duration::from_micros(1), check).await;
    assert!(in_place.is_err(), "the check ran on the request thread");
    assert_eq!(
        u.check_password("nobody", "some password")
            .await
            .unwrap()
            .unwrap_err(),
        AuthError::WrongCredentials
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn many_sign_ins_at_once_wait_their_turn() {
    let u = users(false);
    u.create("Doodz", "correct horse", false).await.unwrap();
    let slots = hashing_slots();
    let checks = (0..slots * 4).map(|i| {
        let u = u.clone();
        tokio::spawn(async move { u.check_password("Doodz", &format!("guess {i}")).await })
    });
    let mut most = 0;
    let checks: Vec<_> = checks.collect();
    while checks.iter().any(|c| !c.is_finished()) {
        most = most.max(slots - u.hashing.available_permits());
        tokio::task::yield_now().await;
    }
    assert!(most <= slots, "{most} checks at once for {slots} slots");
    for c in checks {
        assert_eq!(
            c.await.unwrap().unwrap().unwrap_err(),
            AuthError::WrongCredentials
        );
    }
}

#[tokio::test]
async fn the_relay_account_only_sees_the_library() {
    // ADR-031: an OctoFiesta in front of this server comes back with the relay's account.
    let u = users(false).with_relay_account(Some(" OctoFiesta "));
    assert_eq!(u.relay_account(), Some("octofiesta"));
    // Even as an administrator, and whatever its own limits say.
    let relay = u
        .create("octofiesta", "relay password", true)
        .await
        .unwrap();
    u.set_limits(&relay.id, admin::Limits::default())
        .await
        .unwrap();
    let limits = u.limits(&relay.id).await.unwrap();
    assert!(!limits.can_online, "no online catalog nor providers");
    assert!(!limits.can_import);
    assert!(limits.can_download, "the rest is untouched");

    let other = u.create("alice", "her password", false).await.unwrap();
    assert!(u.limits(&other.id).await.unwrap().can_online);
    let admin = u.create("doodz", "his password", true).await.unwrap();
    assert!(u.limits(&admin.id).await.unwrap().can_online);

    // No relay, no special account.
    assert_eq!(
        users(false).with_relay_account(Some("  ")).relay_account(),
        None
    );
}
