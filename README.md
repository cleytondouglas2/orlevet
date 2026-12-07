# Orlevet

Plataforma multiempresa de gestão veterinária e pet shop. Esta entrega cobre a fundação e os primeiros fluxos operacionais. O projeto pode ser executado no Work com dados persistentes e uma base separada de demonstração.

## Executar

Requer Node.js 24. O projeto usa os módulos HTTP, criptográficos e SQLite do Node, sem dependências npm externas.

```bash
mkdir -p data
npm run provision -- admin@example.test "Administrador" data/convite.txt
ENABLE_DEMO=1 npm start
```

Abra `http://localhost:3000`. Use o link individual de `data/convite.txt` para definir a senha. A demonstração fica em `/demo` e usa outro banco. Os convites do ambiente privado expiram em 48 horas e têm uso único. Compartilhe cada convite apenas com o destinatário.

```bash
npm test
```

Os testes levantam um servidor temporário e usam bancos isolados em memória. A prévia privada do Work tem configuração própria de origem HTTPS. `/healthz` verifica conectividade com o banco e disponibilidade da aplicação.

- [Guia de uso](docs/uso.md)
- [Arquitetura e operação](docs/arquitetura.md)
- [Implantação no Render](docs/render.md)
- [Situação das fases e dependências](docs/entrega.md)
- [Identidade visual e consulta do nome](docs/marca.md)
