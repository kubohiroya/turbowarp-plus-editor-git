type Rules = typeof import('@kubohiroya/turbowarp-plus-editor-auth').repositoryCreationRules;
type Fields = {owner: string; name: string; description: string; topics: string};
type Result = {ok: false; field: keyof Fields} |
    {ok: true; value: Omit<Fields, 'topics'> & {topics: readonly string[]}};

/** Form input only. The remote URL and creation grant are rechecked at their own boundaries. */
export function createRepositoryFormValidation(rules: Rules) {
    const topics = (raw: string) => rules.topics(raw.split(',').map(item => item.trim()).filter(Boolean));
    return {
        topics,
        parseUrl(raw: string) {
            const match = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/?$/iu.exec(raw.trim());
            if (!match) return null;
            const owner = match[1];
            const name = match[2].replace(/\.git$/iu, '');
            return rules.owner(owner) && rules.name(name) ? {owner, name} : null;
        },
        check(input: Fields): Result {
            const {owner} = input;
            const name = input.name.trim();
            const description = input.description.trim();
            if (!rules.name(name)) return {ok: false, field: 'name'};
            const values = topics(input.topics);
            if (!values) return {ok: false, field: 'topics'};
            if (!rules.owner(owner)) return {ok: false, field: 'owner'};
            if (!rules.description(description)) return {ok: false, field: 'description'};
            return {ok: true, value: {owner, name, description, topics: values}};
        }
    };
}
