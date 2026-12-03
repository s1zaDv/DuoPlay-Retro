# Painel administrativo do DuoPlay

**Endereço:** `https://duoplayretro.netlify.app/admin/`
**Backend:** Função de Borda do Supabase `painel` (já publicada). Código em `supabase/functions/painel/index.ts`.
**Banco:** tabelas `dp_admins`, `dp_admin_sessions`, `dp_admin_audit`, `dp_licenses` (migração `duoplay_painel_vinculo_e_tokens`).

## Como o acesso é protegido
- **4 camadas no login:** e-mail, senha, chave de acesso e código de 6 dígitos do autenticador. Qualquer erro devolve a mesma mensagem (não revela qual camada falhou).
- **Senha:** PBKDF2-SHA256 (310 mil voltas). **Chave de acesso:** só o hash fica no banco. **Segredo do autenticador:** criptografado no banco; cada código vale uma vez só.
- **Bloqueio:** 5 erros seguidos bloqueiam a conta por 15 minutos; há limite de tentativas por IP e por e-mail.
- **Sessão:** token aleatório (só o hash fica no banco), vale no máximo 8 h e cai após 30 min sem uso. A interface também sai sozinha após 25 min parada.
- **Senha temporária:** o painel obriga a troca antes de liberar qualquer tela.
- **Auditoria:** login, falhas, troca de senha, banimentos e todo token criado ou revogado ficam registrados.
- **Papéis:** `dono` e `administrador` (tudo), `suporte` (usuários), `financeiro` (pedidos), `leitura` (só ver).

## Tokens (licenças)
Só vale no app token criado por **duas origens**: o **Duoly** (depois de pagamento validado no Mercado Pago) ou o **painel**. O banco recusa qualquer outra linha (restrição `dp_licenses_origin_chk`).

| Duração | Como gerar no painel | Como fica no banco |
|---|---|---|
| 1 mês / 3 meses / 6 meses / 1 ano | botões prontos (30, 90, 180 e 365 dias) | `duration_days` |
| Personalizado | dias (0 a 3650) + horas (0 a 23) | `duration_seconds` |
| Permanente | opção "Permanente" | sem duração; nunca expira até ser revogado |

- O prazo começa a contar quando o **token é ativado no app**, não quando é gerado.
- O token aparece **uma única vez** na tela de geração (só o hash fica guardado).
- Cada token ativa uma vez e fica ligado à conta de quem ativou. Outra conta não consegue usar.
- O servidor recusa a licença na consulta seguinte. O app consulta ao voltar para o primeiro plano e a cada hora em uso.
- Formato: 32 caracteres, prefixo DPLY e 28 símbolos aleatórios.

## Tarefas comuns
**Trocar a senha:** painel → Segurança → Trocar senha (12+ caracteres, com maiúscula, minúscula e número). As outras sessões são encerradas.
**Gerar novo segredo do autenticador:** painel → Segurança → Código do autenticador → informe a senha. O segredo novo aparece uma vez; o antigo deixa de funcionar.
**Trocar a chave de acesso** (não há botão; peça ao assistente ou rode no SQL Editor do Supabase):
```sql
-- 1) gere a chave no seu computador:  node -e "const c=require('crypto');const A='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let k='';for(let i=0;i<28;i++)k+=A[c.randomInt(32)];const key='DPK-'+k.match(/.{4}/g).join('-');console.log(key, c.createHash('sha256').update('dpk:'+key).digest('hex'))"
-- 2) cole o hash (segundo valor) aqui e guarde a chave (primeiro valor) num gerenciador de senhas:
update public.dp_admins set key_hash = 'COLE_O_HASH', fails = 0, locked_until = null where email = 's1zadev07@gmail.com';
delete from public.dp_admin_sessions where admin_id = (select id from public.dp_admins where email = 's1zadev07@gmail.com');
```
**Desbloquear uma conta bloqueada:** `update public.dp_admins set fails = 0, locked_until = null where email = '...';`
**Encerrar todas as sessões:** `delete from public.dp_admin_sessions;`
**Adicionar outra pessoa da equipe:** peça ao assistente (ele gera senha temporária, chave e segredo e grava só os hashes).
**Atualizar o backend:** reenvie `supabase/functions/painel/index.ts` pelo plugin do Supabase ou com `supabase functions deploy painel --no-verify-jwt`.

## Cuidados
- Guarde a chave de acesso e o segredo do autenticador em gerenciador de senhas. Quem tiver os quatro itens entra no painel.
- A página `/admin/` não é indexada (robots, cabeçalhos e meta). Mesmo assim, não divulgue o endereço.
- O painel usa a chave de serviço do Supabase só dentro da função de borda. Ela nunca vai para o navegador.
