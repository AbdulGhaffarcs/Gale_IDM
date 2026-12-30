## How to Contribute

We welcome contributions to Gale_IDM! Whether you're fixing bugs, adding features, or improving documentation, your help is appreciated.

### Getting Started

1. Fork the repository
2. Clone your fork locally
3. Create a new branch for your feature or bug fix
4. Install dependencies with `npm ci`
5. Make your changes
6. Run the relevant checks (see **Testing**)
7. Commit your changes with clear commit messages
8. Push to your branch
9. Open a Pull Request

### Code Style

- Please follow the existing code style in the project
- Keep commits atomic and meaningful
- Include descriptive commit messages
- Update documentation as needed

### Testing

Run the standalone smoke tests before opening a Pull Request:

```bash
for test_file in test/smoke*.js; do node "$test_file"; done
```

There is no `npm test` script. If your change affects packaging or startup,
also build or launch Gale as appropriate and include the result in your PR.

### Pull Requests

- Explain what changed and why, and link any related issue.
- Describe the checks you ran and their results.
- Keep the PR focused; update relevant documentation when behavior or setup changes.

### Reporting Issues

- Check existing issues to avoid duplicates
- Provide clear description of the issue
- Include steps to reproduce for bugs
- Mention your environment (OS, Node version, etc.)

### Releases

Release publishing is maintainer-only. Release tags must match the version in
`package.json`; pushing a matching `v*` tag triggers the GitHub Actions release
workflow. See the README's **Publishing an update** section for the release
steps, and verify the workflow has published the release before announcing it.

## Contributors

- [@AbdulGhaffarcs](https://github.com/AbdulGhaffarcs) - Project Creator

## License

By contributing to Gale_IDM, you agree that your contributions will be licensed under its MIT License.

---

For more information, please check the [README](README.md) and [LICENSE](LICENSE) files.
