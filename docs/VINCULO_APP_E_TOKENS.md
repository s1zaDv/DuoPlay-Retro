# Vínculo do app com a conta e resgate de token (para o app Android)

## O que estava errado e o que mudou no servidor
- **Antes:** no primeiro "ok" o servidor apagava o código. Se a resposta se perdesse ou o app repetisse a consulta, vinha "expirado": o site mostrava "vinculado" e o app pedia para tentar de novo.
- **Agora (já no banco):** o código vale **30 minutos**; depois de aprovado, o app pode consultar de novo e **continua recebendo `ok`** (cada consulta devolve um token novo e invalida o anterior, até 5 vezes). **Guarde sempre o último token recebido.**

## Fluxo no app (TV box ou celular)
1. `POST /api/app/device/start` → guarde `device_code` (segredo) e mostre `user_code` (`ABCD-1234`).
2. **Link direto (substitui digitar o código):** `https://duoplayretro.netlify.app/conta.html?code=ABCD-1234`
   - Na TV: mostre esse endereço e um **QR code** dele.
   - No celular: um botão **"Abrir validação"** que abre o link no navegador (Intent `ACTION_VIEW`).
   - A página entra sozinha na aba App e **preenche o código e pede um toque em Vincular**. Se a pessoa ainda não estiver logada, ela entra e confirma o código exibido pelo aparelho.
3. O app consulta `POST /api/app/device/poll` com o `device_code` a cada 3 a 5 s, **sem trocar de código enquanto ele estiver válido** (não chame `start` de novo a cada reabertura: guarde `device_code` e `user_code` e só peça outro quando vier `expired`).
4. Ao receber `{"status":"ok","app_token":"dpapp_..."}`, salve o token e pare. Se a resposta tiver se perdido, consulte de novo: virá um token novo válido.
5. Após confirmar, “Voltar ao DuoPlay” abre `duoplayretro://vinculado`.

## Token de licença (plano)
- `POST /api/app/license/redeem` com `Authorization: Bearer dpapp_...` e corpo `{"token":"DPLY-XXXX-XXXX-XXXX-XXXX-XXXX"}` → `{"ok":true}` ou `{"ok":false}`. A resposta é a mesma para token inexistente, expirado, revogado ou de outra conta (de propósito).
- `GET /api/app/license` → `{"active":true|false}`: a conta tem licença ativa? Consulte ao abrir o app e a cada hora.
- Novos tokens do painel têm 32 caracteres (DPLY e 28 símbolos). O resgate também aceita o formato DPLY anterior e tokens hexadecimais antigos devidamente emitidos. Aceite o código com ou sem traços e em qualquer caixa; o servidor normaliza. Limite de 10 tentativas a cada 15 min.
- Prazos: 1 mês, 3, 6, 1 ano, permanente ou personalizado (dias e horas). O prazo começa na ativação.
- Só valem tokens criados pelo **Duoly** (após pagamento validado) ou pelo **painel**.
- Licença ligada à **conta** (vale em qualquer aparelho vinculado a essa conta); outra conta não consegue reutilizar o mesmo token.
