// Load the password exchange only for a locked game. Registration happens entirely on the host.
async function protocol() {
  const opaque = await import('../vendor/opaque/index.js');
  await opaque.ready;
  return opaque;
}

export async function protectRoom(gameId, password) {
  const { client, server } = await protocol();
  const serverSetup = server.createSetup();
  const { registrationRequest, clientRegistrationState } = client.startRegistration({ password });
  const { registrationResponse } = server.createRegistrationResponse({ serverSetup, userIdentifier: gameId, registrationRequest });
  const { registrationRecord } = client.finishRegistration({ password, clientRegistrationState, registrationResponse });
  const pending = new Map();

  return {
    waiting(peer) {
      return pending.has(peer);
    },
    forget(peer) {
      pending.delete(peer);
    },
    check(peer, message) {
      const previous = pending.get(peer);
      pending.delete(peer);
      try {
        if (message.proof === undefined && typeof message.login === 'string' && message.login.length <= 512) {
          const { serverLoginState, loginResponse } = server.startLogin({
            serverSetup,
            userIdentifier: gameId,
            registrationRecord,
            startLoginRequest: message.login
          });
          pending.set(peer, { serverLoginState, expires: Date.now() + 30000 });
          return { challenge: loginResponse };
        }
        if (previous && previous.expires > Date.now() && typeof message.proof === 'string' && message.proof.length <= 512) {
          return { accepted: !!server.finishLogin({ serverLoginState: previous.serverLoginState, finishLoginRequest: message.proof }) };
        }
      } catch {
        // Invalid protocol messages fail like a wrong password.
      }
      return { accepted: false };
    }
  };
}

export async function startRoomLogin(password) {
  const { client } = await protocol();
  const attempt = client.startLogin({ password });
  return {
    login: attempt.startLoginRequest,
    finish(loginResponse) {
      try {
        if (!attempt.clientLoginState || typeof loginResponse !== 'string' || loginResponse.length > 1024) return '';
        return client.finishLogin({ password, clientLoginState: attempt.clientLoginState, loginResponse })?.finishLoginRequest || '';
      } catch {
        return '';
      } finally {
        password = '';
        attempt.clientLoginState = '';
      }
    }
  };
}
