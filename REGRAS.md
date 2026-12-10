# REGRAS DO PROJETO — App de Interações Medicamentosas

**Arquitetura:** Aplicativo único em Flutter (Android, iOS e Web) com backend único (API + PostgreSQL).

> **Regra de Governança:** Ler este arquivo (`REGRAS.md`) no início de **toda** tarefa futura. Se qualquer pedido ou requisito conflitar com uma ou mais regras abaixo, **pare imediatamente e reporte o conflito** antes de continuar.

---

## Regras Obrigatórias

1. **Consulta exclusiva à base própria estruturada**
   - O motor de interações consulta **SOMENTE** a base própria estruturada.
   - Nunca gerar, completar ou classificar uma interação fora dessa base.
   - Qualquer par fora da base deve retornar exatamente: **"sem interação conhecida nesta base"**.

2. **Papel estritamente informativo e de alerta**
   - O app informa e alerta.
   - Nunca diagnostica, prescreve ou manda parar, trocar ou ajustar qualquer remédio.

3. **Alerta grave sempre gratuito**
   - Alerta grave **nunca** fica atrás de pagamento, em nenhum plano.

4. **Transparência de origem e versão**
   - Todo resultado mostra a **fonte** e a **versão da base**.

5. **Proteção contra remoção automática de alertas graves**
   - Nenhuma atualização automática remove um alerta grave sem **revisão humana**.

6. **Zero dados reais de pacientes**
   - Nenhum dado real de paciente pode constar no projeto, nos testes ou nos exemplos.
   - Utilizar **apenas dados fictícios**.

7. **Segredos apenas em variáveis de ambiente**
   - Nenhuma credencial, chave ou segredo no código-fonte ou no repositório — apenas em variáveis de ambiente.
